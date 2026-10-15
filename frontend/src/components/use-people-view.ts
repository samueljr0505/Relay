import { useState } from "react";

import { PeopleSort } from "@/features/people/api";
import { PEOPLE_PAGE_SIZE, usePeople } from "@/features/people/use-people";

import { PEOPLE_SORTABLE_COLUMNS, PEOPLE_TAB_STAGES } from "./crm-workspace-model";

const REAL_STAGES = ["prospect", "searcher", "operator", "exited_operator"] as const;

/** The People table's server-side view: tab, sort, page size and the "unknown dates" filter, over the records they select. */
export function usePeopleView(query: string) {
  const [lifecycleStage, setLifecycleStage] = useState("");
  const [missingDatesOnly, setMissingDatesOnly] = useState(false);
  const [sort, setSort] = useState<PeopleSort>("newest");
  const [pageSize, setPageSize] = useState<number>(PEOPLE_PAGE_SIZE);
  const { items, total, lifecycle_counts: lifecycleCounts, page, has_next: hasNext, setPage, add, remove, replace, applyStageChange, refresh, error } = usePeople(query, lifecycleStage, sort, pageSize, missingDatesOnly);

  // The "All" tab's count must stay the grand total regardless of which tab is selected — summing
  // only the real lifecycle stages (not "investor", which overlaps other stages) gives that,
  // the same way each stage's own badge already does, instead of reusing total, which is
  // scoped to whichever tab/filter is currently applied.
  const allCount = REAL_STAGES.reduce((sum, stage) => sum + (lifecycleCounts[stage] ?? 0), 0);

  function selectTab(index: number) {
    setLifecycleStage(PEOPLE_TAB_STAGES[index]);
    setPage(1);
  }
  function tabCount(index: number): string {
    return index === 0 ? allCount.toLocaleString() : (lifecycleCounts[PEOPLE_TAB_STAGES[index]] ?? 0).toLocaleString();
  }
  function toggleSort(column: string) {
    const key = PEOPLE_SORTABLE_COLUMNS[column];
    if (!key) return;
    setSort(sort === `${key}_asc` ? `${key}_desc` as PeopleSort : sort === `${key}_desc` ? "newest" : `${key}_asc` as PeopleSort);
    setPage(1);
  }
  function changeMissingDatesOnly(next: boolean) {
    setMissingDatesOnly(next);
    setPage(1);
  }
  function changePageSize(size: number) {
    setPageSize(size);
    setPage(1);
  }

  return {
    records: items, total, error, page, hasNext, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)),
    lifecycleStage, missingDatesOnly, sort,
    selectTab, tabCount, toggleSort, changeMissingDatesOnly, changePageSize, setPage,
    add, remove, replace, applyStageChange, refresh,
  };
}
