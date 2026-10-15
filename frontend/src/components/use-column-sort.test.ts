import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useColumnSort } from "./use-column-sort";

describe("useColumnSort", () => {
  it("flips the direction when the sorted column is clicked again", () => {
    const { result } = renderHook(() => useColumnSort("Name", "asc", "Date"));

    act(() => result.current.toggle("Name"));
    expect(result.current).toMatchObject({ column: "Name", direction: "desc" });
    act(() => result.current.toggle("Name"));
    expect(result.current).toMatchObject({ column: "Name", direction: "asc" });
  });

  it("starts a newly clicked column ascending, except the descending-first one", () => {
    const { result } = renderHook(() => useColumnSort("Name", "asc", "Date"));

    act(() => result.current.toggle("Country"));
    expect(result.current).toMatchObject({ column: "Country", direction: "asc" });
    act(() => result.current.toggle("Date"));
    expect(result.current).toMatchObject({ column: "Date", direction: "desc" });
  });
});
