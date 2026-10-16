import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";

// The "Initiate login URI" in the WorkOS dashboard: where WorkOS sends people to start a sign-in
// itself, such as after they accept an invitation.
export async function GET(): Promise<never> {
  redirect(await getSignInUrl());
}
