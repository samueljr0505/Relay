import { useState } from "react";

import { PEOPLE_PAGE_SIZE } from "@/features/people/use-people";

/** Paging for a table whose rows are all loaded and filtered in the browser (search funds and operating companies). */
export function useClientPaging(rowCount: number) {
  const [requestedPage, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState<number>(PEOPLE_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(rowCount / pageSize));
  // Filtering can leave fewer pages than the one asked for, so show the last one instead of an empty page.
  const page = Math.min(requestedPage, pageCount);

  function setPageSize(size: number) {
    setPageSizeState(size);
    setPage(1);
  }
  function slice<T>(rows: T[]): T[] {
    return rows.slice((page - 1) * pageSize, page * pageSize);
  }

  return { page, pageSize, pageCount, hasNext: page < pageCount, setPage, setPageSize, slice };
}
