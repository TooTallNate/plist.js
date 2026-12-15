import type { BuildOperations, ParseOperations } from '../src/index.js';

/**
 * A handle model for testing pluggable operations: values live in a "heap"
 * the library can't see, and are passed around as opaque handles. If a
 * builder touched a handle directly instead of going through the
 * operations, it would see an empty frozen object, not the value.
 */
export class Heap {
  #values = new Map<object, unknown>();

  /** Wrap a value in a fresh opaque handle */
  handle(value: unknown): object {
    const h = Object.freeze(Object.create(null));
    this.#values.set(h, value);
    return h;
  }

  /** The value behind a handle */
  deref(handle: unknown): unknown {
    if (!this.#values.has(handle as object)) throw new Error('not a handle');
    return this.#values.get(handle as object);
  }

  get size(): number {
    return this.#values.size;
  }

  /** `BuildOperations` over handles, implemented with plain JS on the dereferenced values */
  buildOperations(): BuildOperations {
    const d = (h: unknown) => this.deref(h);
    return {
      typeOf: (h) => {
        const v = d(h);
        return v === null ? 'null' : typeof v;
      },
      toPrimitive: (h) => d(h) as boolean | number | bigint | string,
      kindOf: (h) => {
        const v = d(h);
        if (Array.isArray(v)) return 'array';
        if (v instanceof Date) return 'date';
        if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return 'data';
        return 'dict';
      },
      timeOf: (h) => (d(h) as Date).getTime(),
      bytesOf: (h) => {
        const v = d(h) as ArrayBuffer | ArrayBufferView;
        return ArrayBuffer.isView(v)
          ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()
          : new Uint8Array(v).slice();
      },
      lengthOf: (h) => (d(h) as unknown[]).length,
      keysOf: (h) => Object.keys(d(h) as object),
      get: (h, key) => this.handle((d(h) as Record<string | number, unknown>)[key]),
    };
  }

  /**
   * `ParseOperations` that create every value in the heap and return a
   * handle. Containers are plain JS values in the heap, holding handles.
   */
  parseOperations(): ParseOperations {
    return {
      fromPrimitive: (value) => this.handle(value),
      createDate: (time) => this.handle(new Date(time)),
      createData: (bytes) => this.handle(bytes.slice()),
      createArray: () => this.handle([]),
      createDict: () => this.handle(Object.create(null)),
      set: (target, key, value) => {
        (this.deref(target) as Record<string | number, unknown>)[key] = value;
      },
    };
  }

  /** Deeply dereference a value created by `parseOperations()` into plain JS */
  materialize(handle: unknown): unknown {
    const v = this.deref(handle);
    if (Array.isArray(v)) return v.map((h) => this.materialize(h));
    if (v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === null) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v)) out[k] = this.materialize((v as Record<string, unknown>)[k]);
      return out;
    }
    return v;
  }
}
