/**
 * Example: plist.js building and parsing values that live inside a QuickJS
 * VM (quickjs-wasi), entirely from the host, through `JSValueHandle`s. Not
 * part of the public API; test/quickjs-wasi.test.ts keeps the operations
 * interface honest for this use case. Requires quickjs-wasi 3.10+.
 *
 * - `buildOperations` read guest values without running guest code: engine
 *   brand checks (`isDate`, `isArray`, `className`, `isProxy`), intrinsics
 *   captured at boot and called with an explicit receiver, and descriptor
 *   reads instead of `[[Get]]`. Getters and proxies are refused.
 * - `parseOperations` create values inside the VM, with the captured `Date`
 *   constructor and host APIs (`newObject`, `newArray`, `newUint8Array`,
 *   `defineProp`) that never run guest code either, so a setter on the
 *   guest's `Object.prototype` can't intercept them.
 *
 * "Captured at boot" means taken from the VM before any user code runs, and
 * held only on the host, so patching `Date.prototype.getTime` (or anything
 * else) inside the VM afterwards has no effect.
 *
 * Handles: the operations create a handle for every value they touch, and
 * plist.js never disposes them. Run each build or parse inside
 * `vm.withScope()` (see `buildIn` / `parseInto`), which frees them all.
 */

import type { JSValueHandle, QuickJS } from 'quickjs-wasi';
import type { BuildOperations, ParseOperations } from '../../src/index.js';

/** Engine class names of the data types (`ArrayBuffer` and views) */
const DATA_CLASSES = new Set([
  'ArrayBuffer',
  'DataView',
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float16Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
]);

const CAPTURE_INTRINSICS = `(() => {
  return {
    Date,
    dateGetTime: Date.prototype.getTime,
  };
})()`;

export interface PlistOperations {
  buildOperations: BuildOperations;
  parseOperations: ParseOperations;
  dispose(): void;
}

/**
 * Create host-side plist operations for a VM. Call right after
 * `QuickJS.create()`, before evaluating any user code.
 */
export function createPlistOperations(vm: QuickJS): PlistOperations {
  const intrinsics = vm.evalCode(CAPTURE_INTRINSICS);
  const captured = {
    Date: intrinsics.getProp('Date'),
    dateGetTime: intrinsics.getProp('dateGetTime'),
  };
  intrinsics.dispose();

  /** Call a captured function with an explicit receiver, and read a number from the result */
  const callNumber = (fn: JSValueHandle, receiver: JSValueHandle): number =>
    vm.callFunction(fn, receiver).consume((h) => h.toNumber());

  // Typed as the complete interfaces (not Partial): if plist.js adds an
  // operation this implementation lacks, compilation fails.
  const buildOperations: BuildOperations = {
    typeOf: (h: JSValueHandle) => (h.isNull ? 'null' : (h.typeof as ReturnType<BuildOperations['typeOf']>)),

    toPrimitive: (h: JSValueHandle) => {
      if (h.isBool) return h.toBoolean();
      if (h.isNumber) return h.toNumber();
      if (h.isBigInt) return h.toBigInt();
      // only reached for strings, so toString() runs no guest code
      if (h.isString) return h.toString();
      throw new TypeError(`not a primitive: ${h.typeof}`);
    },

    kindOf: (h: JSValueHandle) => {
      // A Proxy would run trap code for every question asked about it
      if (h.isProxy) throw new TypeError('refusing to serialize a Proxy');
      if (h.isArray) return 'array';
      if (h.isDate) return 'date';
      // the engine's class table: trap-free, and can't be spoofed with
      // Symbol.toStringTag or a borrowed prototype
      const className = h.className;
      if (className !== undefined && DATA_CLASSES.has(className)) return 'data';
      return 'dict';
    },

    timeOf: (h: JSValueHandle) => callNumber(captured.dateGetTime, h),

    // copies only the bytes within a typed array or DataView, using engine
    // internals (no guest getters run)
    bytesOf: (h: JSValueHandle) => h.toUint8Array(),

    lengthOf: (h: JSValueHandle) => {
      // `length` is an own data property of an array, so no getter runs
      const descriptor = h.getOwnPropertyDescriptor('length');
      return descriptor?.value?.consume((v) => v.toNumber()) ?? 0;
    },

    keysOf: (h: JSValueHandle) => h.keys(),

    get: (h: JSValueHandle, key: string | number) => {
      const descriptor = h.getOwnPropertyDescriptor(String(key));
      if (!descriptor) return vm.undefined;
      if (descriptor.value === undefined) {
        descriptor.get?.dispose();
        descriptor.set?.dispose();
        throw new TypeError(`refusing to run the getter of "${key}"`);
      }
      return descriptor.value;
    },
  };

  const parseOperations: ParseOperations = {
    fromPrimitive: (value) => (typeof value === 'bigint' ? vm.newBigInt(value) : vm.hostToHandle(value)),

    createDate: (time) => {
      const timeHandle = vm.newNumber(time);
      try {
        return vm.construct(captured.Date, timeHandle);
      } finally {
        timeHandle.dispose();
      }
    },

    createData: (bytes) => vm.newUint8Array(bytes),
    createArray: () => vm.newArray(),
    createDict: () => vm.newObject(),

    // defineProp creates an own data property directly, so no setter
    // inherited from the guest's Object.prototype or Array.prototype runs
    set: (target: JSValueHandle, key, value: JSValueHandle) => {
      target.defineProp(String(key), value, { writable: true, enumerable: true, configurable: true });
    },
  };

  return {
    buildOperations,
    parseOperations,
    dispose() {
      for (const handle of Object.values(captured)) handle.dispose();
    },
  };
}

/** Run a build with the handle operations, freeing every handle it creates */
export function buildIn<T>(vm: QuickJS, fn: () => T): T {
  return vm.withScope(() => fn());
}

/** Run a parse with the handle operations, returning an owned handle to the result */
export function parseInto(vm: QuickJS, fn: () => unknown): JSValueHandle {
  return vm.withScope((scope) => scope.escape(fn() as JSValueHandle));
}
