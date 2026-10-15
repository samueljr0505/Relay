import { useState } from "react";

export type SortDirection = "asc" | "desc";

/**
 * Click-to-sort state for a table sorted in the browser: clicking the sorted column flips it, and
 * clicking another starts there (`descendingFirst` is the one column that begins newest-first).
 */
export function useColumnSort(initialColumn: string, initialDirection: SortDirection, descendingFirst: string) {
  const [column, setColumn] = useState(initialColumn);
  const [direction, setDirection] = useState<SortDirection>(initialDirection);
  function toggle(next: string) {
    if (column === next) { setDirection((current) => (current === "asc" ? "desc" : "asc")); return; }
    setColumn(next);
    setDirection(next === descendingFirst ? "desc" : "asc");
  }
  return { column, direction, toggle };
}
