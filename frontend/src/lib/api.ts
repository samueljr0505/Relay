/** Shown when a request to the CRM API never got a response. Every request goes to this app's own
 * `/api` routes, which pass it to the backend with the signed-in user's access token (see
 * src/app/api/[...path]/route.ts), so the browser never needs the backend's address. */
export const API_UNREACHABLE_MESSAGE = "Could not reach the CRM. Check your connection and try again.";
