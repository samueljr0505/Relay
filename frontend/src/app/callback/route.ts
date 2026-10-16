import { handleAuth } from "@workos-inc/authkit-nextjs";

// WorkOS sends people here after they sign in (the redirect URI set in the WorkOS dashboard and in
// NEXT_PUBLIC_WORKOS_REDIRECT_URI). It checks the sign-in, stores the session in an encrypted
// cookie, and returns them to where they were going.
export const GET = handleAuth();
