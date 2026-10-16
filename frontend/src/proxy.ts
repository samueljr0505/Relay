import { authkitProxy } from "@workos-inc/authkit-nextjs";

// Runs before every request (see `config`). It keeps the WorkOS session fresh, refreshing the access
// token before it expires, and sends anyone who isn't signed in to the sign-in page. The CRM is
// private: no page is reachable signed out.
export default authkitProxy({
  middlewareAuth: {
    enabled: true,
    // API calls aren't redirected: a signed-out call gets a 401 from src/app/api/[...path]/route.ts
    // instead of a sign-in page it couldn't follow. The proxy still runs for them, so the session
    // is refreshed. The callback route is allowed automatically.
    unauthenticatedPaths: ["/api/:path*", "/sign-in"],
  },
});

export const config = {
  // Everything except Next.js's static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
