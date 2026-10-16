import { withAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";

/** Where the CRM API listens. Server-side only: browsers talk to this app, never to the API, so
 * the access token stays out of the browser and the API needn't be reachable from the internet. */
const backendUrl = new URL(process.env.API_URL ?? "http://localhost:8000");
// Where the API's routes start, including any path prefix in API_URL.
const backendApiPath = `${backendUrl.pathname.replace(/\/$/, "")}/api/`;

// Only what the API needs crosses over. Cookies (which hold the session) and anything else the
// browser sends stay here.
const FORWARDED_REQUEST_HEADERS = ["accept", "content-type"];
const FORWARDED_RESPONSE_HEADERS = ["content-type", "content-disposition", "cache-control", "www-authenticate"];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Whether another site made this request. The session cookie rides along on any request from the
 * browser, so a change is only accepted from the CRM's own pages: browsers mark every request's
 * origin in Sec-Fetch-Site, and older ones send Origin on cross-site writes. */
function isCrossSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin";
  const origin = request.headers.get("origin");
  return origin !== null && origin !== request.nextUrl.origin;
}

/** Passes a browser's `/api/...` request to the CRM API with the signed-in user's access token. */
async function forward(request: NextRequest, ctx: RouteContext<"/api/[...path]">): Promise<Response> {
  if (!SAFE_METHODS.has(request.method) && isCrossSite(request)) {
    return Response.json({ detail: "Changes can only be made from the CRM itself." }, { status: 403 });
  }
  // The proxy (src/proxy.ts) has already refreshed the session if its token was about to expire.
  const { accessToken } = await withAuth();
  if (!accessToken) {
    return Response.json({ detail: "Your session has ended. Reload the page to sign in again." }, { status: 401 });
  }

  const { path } = await ctx.params;
  const target = new URL(`${backendApiPath}${path.map(encodeURIComponent).join("/")}`, backendUrl);
  // Encoding each segment keeps "../" from climbing out; this makes sure of it.
  if (target.origin !== backendUrl.origin || !target.pathname.startsWith(backendApiPath)) {
    return Response.json({ detail: "Not found." }, { status: 404 });
  }
  target.search = request.nextUrl.search;

  const headers = new Headers({ Authorization: `Bearer ${accessToken}` });
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
      cache: "no-store",
      redirect: "manual",
      signal: request.signal,
    });
  } catch {
    return Response.json({ detail: "The CRM API isn't reachable right now. Try again shortly." }, { status: 502 });
  }

  const responseHeaders = new Headers({ "cache-control": "no-store" });
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { forward as DELETE, forward as GET, forward as PATCH, forward as POST, forward as PUT };
