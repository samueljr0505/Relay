import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { peopleUrl } from "./api";
import { PersonRecord } from "./types";
import { usePeople } from "./use-people";

const empty = { items: [], total: 0, lifecycle_counts: {}, page: 1, page_size: 25, has_next: false };

function mockFetch() {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => empty }) as Response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function requestedUrls(fetchMock: ReturnType<typeof mockFetch>) {
  return fetchMock.mock.calls.map((call) => String((call as unknown[])[0]));
}

afterEach(() => vi.unstubAllGlobals());

describe("peopleUrl", () => {
  it("asks only for people with unknown stage dates when told to", () => {
    expect(peopleUrl(1, 25, "", "", "newest", true)).toContain("missing_dates=true");
    expect(peopleUrl(1, 25, "", "", "newest")).not.toContain("missing_dates");
  });
});

describe("usePeople", () => {
  it("refetches when the unknown-dates filter changes", async () => {
    const fetchMock = mockFetch();
    const { rerender } = renderHook(({ missing }) => usePeople("", "", "newest", 25, missing), { initialProps: { missing: false } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    rerender({ missing: true });

    await waitFor(() => expect(requestedUrls(fetchMock).some((url) => url.includes("missing_dates=true"))).toBe(true));
  });

  it("leaves a new person to the server while the unknown-dates filter is on", async () => {
    const fetchMock = mockFetch();
    const { result } = renderHook(() => usePeople("", "", "newest", 25, true));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    act(() => result.current.add({ id: "p1", first_name: "Ada", last_name: "Lovelace", lifecycle_stage: "prospect" } as PersonRecord));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(result.current.items).toHaveLength(0);
  });
});
