// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const withAuth = vi.hoisted(() => vi.fn());
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth }));

import { DELETE, GET, POST } from "./route";

function context(...path: string[]) {
  return { params: Promise.resolve({ path }) };
}

describe("the /api pass-through", () => {
  const backend = vi.fn<typeof fetch>();

  beforeEach(() => {
    backend.mockReset();
    vi.stubGlobal("fetch", backend);
    withAuth.mockResolvedValue({ accessToken: "access-token-1" });
  });

  it("sends the request to the API with the signed-in user's token, and nothing else of the browser's", async () => {
    backend.mockResolvedValue(Response.json([{ id: "p1" }], { status: 200 }));
    const request = new NextRequest("http://crm.test/api/people?page=2&q=a%20b", {
      headers: { cookie: "wos-session=secret", accept: "application/json", "x-acting-team-member": "someone" },
    });

    const response = await GET(request, context("people"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: "p1" }]);
    const [target, init] = backend.mock.calls[0];
    expect(String(target)).toBe("http://localhost:8000/api/people?page=2&q=a%20b");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer access-token-1");
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("x-acting-team-member")).toBeNull();
  });

  it("forwards bodies, including on DELETE, and passes the API's status through", async () => {
    backend.mockResolvedValue(Response.json({ detail: "Nope" }, { status: 409 }));
    const body = JSON.stringify({ person_ids: ["p1"] });
    const request = new NextRequest("http://crm.test/api/people/bulk", { method: "DELETE", body, headers: { "content-type": "application/json" } });

    const response = await DELETE(request, context("people", "bulk"));

    expect(response.status).toBe(409);
    const [, init] = backend.mock.calls[0];
    expect(init?.method).toBe("DELETE");
    expect(new TextDecoder().decode(init?.body as ArrayBuffer)).toBe(body);
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("encodes path segments so they can't walk to another route", async () => {
    backend.mockResolvedValue(new Response(null, { status: 404 }));
    await GET(new NextRequest("http://crm.test/api/people/x"), context("people", "../../health"));

    expect(String(backend.mock.calls[0][0])).toBe("http://localhost:8000/api/people/..%2F..%2Fhealth");
  });

  it("refuses without calling the API when nobody is signed in", async () => {
    withAuth.mockResolvedValue({ user: null });

    const response = await POST(new NextRequest("http://crm.test/api/people", { method: "POST", body: "{}" }), context("people"));

    expect(response.status).toBe(401);
    expect((await response.json()).detail).toMatch(/sign in again/);
    expect(backend).not.toHaveBeenCalled();
  });

  it("refuses changes from another site, which the session cookie would otherwise authorize", async () => {
    const crossSite = new NextRequest("http://crm.test/api/people/p1/lifecycle/undo", { method: "POST", headers: { "sec-fetch-site": "same-site" } });
    const oldBrowser = new NextRequest("http://crm.test/api/people/p1/lifecycle/undo", { method: "POST", headers: { origin: "http://evil.test" } });

    for (const request of [crossSite, oldBrowser]) {
      expect((await POST(request, context("people", "p1", "lifecycle", "undo"))).status).toBe(403);
    }
    expect(backend).not.toHaveBeenCalled();
  });

  it("accepts changes from the CRM's own pages, and reads from anywhere it's signed in", async () => {
    backend.mockResolvedValue(Response.json({}, { status: 200 }));
    const ownPage = new NextRequest("http://crm.test/api/people/p1/lifecycle/undo", { method: "POST", headers: { "sec-fetch-site": "same-origin" } });
    const linkedRead = new NextRequest("http://crm.test/api/people", { headers: { "sec-fetch-site": "cross-site" } });

    expect((await POST(ownPage, context("people", "p1", "lifecycle", "undo"))).status).toBe(200);
    expect((await GET(linkedRead, context("people"))).status).toBe(200);
  });

  it("reports an unreachable API as a gateway error", async () => {
    backend.mockRejectedValue(new TypeError("fetch failed"));

    const response = await GET(new NextRequest("http://crm.test/api/people"), context("people"));

    expect(response.status).toBe(502);
  });
});
