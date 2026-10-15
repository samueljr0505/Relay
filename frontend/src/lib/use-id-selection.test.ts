import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useIdSelection } from "@/lib/use-id-selection";

describe("useIdSelection", () => {
  it("ticks and unticks single ids", () => {
    const { result } = renderHook(() => useIdSelection());

    act(() => result.current.toggle("a"));
    act(() => result.current.toggle("b"));
    expect(result.current.ids).toEqual(["a", "b"]);
    act(() => result.current.toggle("a"));
    expect(result.current.ids).toEqual(["b"]);
  });

  it("ticks a whole page, keeping other pages, and unticks it when it is already all ticked", () => {
    const { result } = renderHook(() => useIdSelection());

    act(() => result.current.toggle("other"));
    act(() => result.current.togglePage(["a", "b"]));
    expect(result.current.ids).toEqual(["other", "a", "b"]);
    act(() => result.current.togglePage(["a", "b", "c"]));
    expect(result.current.ids).toEqual(["other", "a", "b", "c"]);
    act(() => result.current.togglePage(["a", "b", "c"]));
    expect(result.current.ids).toEqual(["other"]);
  });

  it("clears, and drops only the ids that were removed", () => {
    const { result } = renderHook(() => useIdSelection());

    act(() => result.current.togglePage(["a", "b", "c"]));
    act(() => result.current.drop(["b", "zzz"]));
    expect(result.current.ids).toEqual(["a", "c"]);
    act(() => result.current.clear());
    expect(result.current.ids).toEqual([]);
  });
});
