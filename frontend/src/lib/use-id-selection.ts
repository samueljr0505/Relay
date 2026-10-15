import { useCallback, useState } from "react";

/** The ids ticked in a table: toggle one, toggle a whole page, clear, or drop ids that were deleted. */
export function useIdSelection() {
  const [ids, setIds] = useState<string[]>([]);
  const toggle = useCallback((id: string) => {
    setIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }, []);
  // A page that is already fully ticked is unticked; otherwise every id on it is added.
  const togglePage = useCallback((pageIds: string[]) => {
    setIds((current) => (pageIds.every((id) => current.includes(id)) ? current.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...current, ...pageIds]))));
  }, []);
  const clear = useCallback(() => setIds([]), []);
  const drop = useCallback((removed: string[]) => {
    setIds((current) => current.filter((id) => !removed.includes(id)));
  }, []);
  return { ids, toggle, togglePage, clear, drop };
}
