import "server-only";

import { deletePrefix } from "./azure";

/** Every blob a user owns lives under this prefix, so account deletion is one prefix delete. */
export function userPrefix(userId: string): string {
  return `users/${userId}/`;
}

export function labPrefix(userId: string, labId: string): string {
  return `${userPrefix(userId)}labs/${labId}/`;
}

export async function purgeUserData(userId: string): Promise<void> {
  // Database rows cascade from the user row; files are removed here first.
  await deletePrefix(userPrefix(userId));
}
