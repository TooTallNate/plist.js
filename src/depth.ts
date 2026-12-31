/**
 * The most arrays and dictionaries a value may be nested in, as in
 * CoreFoundation on macOS. Without a limit, a deeply nested plist would
 * overflow the call stack of the recursive parsers.
 */
export const MAX_DEPTH = 512;

/** Throws when a value at `depth` (the root is at 0) is nested too deeply */
export function assertDepth(depth: number): void {
  if (depth > MAX_DEPTH) {
    throw new Error(`Too many nested arrays or dictionaries (more than ${MAX_DEPTH})`);
  }
}
