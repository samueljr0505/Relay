import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useClientPaging } from "./use-client-paging";

describe("useClientPaging", () => {
  it("slices the rows to the current page and reports whether another follows", () => {
    const rows = Array.from({ length: 60 }, (_, index) => index);
    const { result } = renderHook(() => useClientPaging(rows.length));

    expect(result.current.pageCount).toBe(3);
    expect(result.current.slice(rows)).toHaveLength(25);
    expect(result.current.hasNext).toBe(true);

    act(() => result.current.setPage(3));
    expect(result.current.slice(rows)).toEqual(rows.slice(50));
    expect(result.current.hasNext).toBe(false);
  });

  it("falls back to the last page when filtering leaves fewer pages, and a new size starts over", () => {
    const { result, rerender } = renderHook(({ count }) => useClientPaging(count), { initialProps: { count: 60 } });
    act(() => result.current.setPage(3));

    rerender({ count: 30 });
    expect(result.current.page).toBe(2);

    act(() => result.current.setPageSize(50));
    expect(result.current).toMatchObject({ page: 1, pageSize: 50, pageCount: 1 });
  });
});
