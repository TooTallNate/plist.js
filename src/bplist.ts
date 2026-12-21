/**
 * The header CoreFoundation checks for: "bplist0" followed by any one
 * character (`bplist00`, `bplist01`, ...)
 */
export const BPLIST_MAGIC_PREFIX = 'bplist0';

/** The header of a binary plist, as written */
export const BPLIST_MAGIC = `${BPLIST_MAGIC_PREFIX}0`;

/** Milliseconds between 1970-01-01 and 2001-01-01, the epoch of binary plist dates */
export const EPOCH_2001 = 978307200000;
