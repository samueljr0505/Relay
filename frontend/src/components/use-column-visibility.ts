import { useMemo } from "react";

import { useOperatingCompanyColumnPreference, usePeopleColumnPreference, useSearchFundColumnPreference } from "@/features/people/view-preferences";

import { configs, PEOPLE_TAB_COLUMNS, PINNED_COLUMN_INDEX, View } from "./crm-workspace-model";

/** Which of a table's columns are shown: the saved choice per table, narrowed by the People tab, with the first column always on. */
export function useColumnVisibility(view: View, columns: string[], lifecycleStage: string) {
  const [peopleColumns, setPeopleColumns] = usePeopleColumnPreference(configs.people.columns);
  const [fundColumns, setFundColumns] = useSearchFundColumnPreference(configs.funds.columns);
  const [companyColumns, setCompanyColumns] = useOperatingCompanyColumnPreference(configs.companies.columns);
  const peopleSet = useMemo(() => new Set(peopleColumns), [peopleColumns]);
  const fundSet = useMemo(() => new Set(fundColumns), [fundColumns]);
  const companySet = useMemo(() => new Set(companyColumns), [companyColumns]);

  function toggleColumn(column: string) {
    if (column === columns[PINNED_COLUMN_INDEX]) return;
    // Re-add in the canonical order so toggling a column back does not reshuffle the table.
    if (view === "people") setPeopleColumns(peopleColumns.includes(column) ? peopleColumns.filter((item) => item !== column) : configs.people.columns.filter((item) => item === column || peopleColumns.includes(item)));
    else if (view === "companies") setCompanyColumns(companyColumns.includes(column) ? companyColumns.filter((item) => item !== column) : configs.companies.columns.filter((item) => item === column || companyColumns.includes(item)));
    else if (view === "funds") setFundColumns(fundColumns.includes(column) ? fundColumns.filter((item) => item !== column) : configs.funds.columns.filter((item) => item === column || fundColumns.includes(item)));
  }
  function isColumnVisible(index: number) {
    if (index === PINNED_COLUMN_INDEX) return true;
    const column = columns[index];
    if (view === "companies") return companySet.has(column);
    if (view === "people") {
      // Each People tab prioritizes a different column set; a column not relevant to the active
      // tab (e.g. Prospect Score outside Prospects, Fund Stage outside Searchers) stays hidden
      // even if the user's column preference has it checked.
      const allowedForTab = PEOPLE_TAB_COLUMNS[lifecycleStage] ?? PEOPLE_TAB_COLUMNS[""];
      return allowedForTab.includes(column) && peopleSet.has(column);
    }
    return fundSet.has(column);
  }
  const displayedColumns = columns.filter((_, index) => isColumnVisible(index));

  return { isColumnVisible, toggleColumn, displayedColumns };
}
