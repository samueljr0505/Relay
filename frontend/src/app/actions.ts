"use server";

import { signOut } from "@workos-inc/authkit-nextjs";

/** Ends the WorkOS session and returns to the sign-in page. */
export async function signOutAction(): Promise<void> {
  await signOut();
}
