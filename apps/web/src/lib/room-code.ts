/**
 * Room codes: 8 characters from an alphabet with no look-alikes (no 0/O, 1/I/L, or U), shown in
 * two groups of four. Typing is forgiving: case, spaces, and dashes are ignored.
 */
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const ROOM_CODE_LENGTH = 8;

export function normalizeRoomCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\-_.]/g, "")
    .slice(0, 16);
}

export function formatRoomCode(code: string): string {
  return code.length === ROOM_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** Answers compare ignoring case, surrounding spaces, and repeated spaces. */
export function normalizeAnswer(input: string): string {
  return input.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}
