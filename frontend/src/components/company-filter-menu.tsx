"use client";

import Dropdown, { MenuHeading } from "@/components/dropdown";

import { CompanyFilters, NO_COMPANY_FILTERS } from "./crm-workspace-model";
import styles from "./crm-workspace.module.css";
import { Icon } from "./workspace-icon";

export function CompanyFilterMenu({
  filters,
  activeCount,
  fundOptions,
  sectorOptions,
  investorOptions,
  open,
  onToggle,
  onDismiss,
  onChange,
}: {
  filters: CompanyFilters;
  activeCount: number;
  fundOptions: (readonly [string, string])[];
  sectorOptions: string[];
  investorOptions: string[];
  open: boolean;
  onToggle: () => void;
  onDismiss: () => void;
  onChange: (next: Partial<CompanyFilters>) => void;
}) {
  return (
    <Dropdown open={open} onToggle={onToggle} onDismiss={onDismiss} menuClassName={styles.filterMenu} label={<><Icon name="filter" />Filter{activeCount > 0 && <b>{activeCount}</b>}</>}>
      <MenuHeading className={styles.filterHeading}>Filter operating companies</MenuHeading>
      <div className={styles.filterField}>
        <span>Search fund</span>
        <select aria-label="Filter by search fund" value={filters.fund} onChange={(event) => onChange({ fund: event.target.value })}>
          <option value="">Any</option>
          <option value="none">Not acquired by a fund</option>
          {fundOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div className={styles.filterField}>
        <span>Sector</span>
        <select aria-label="Filter by sector" value={filters.sector} onChange={(event) => onChange({ sector: event.target.value })}>
          <option value="">Any</option>
          {sectorOptions.map((sector) => <option key={sector} value={sector}>{sector}</option>)}
        </select>
      </div>
      <div className={styles.filterField}>
        <span>Operators</span>
        <select aria-label="Filter by operators" value={filters.operators} onChange={(event) => onChange({ operators: event.target.value as CompanyFilters["operators"] })}>
          <option value="">Any</option>
          <option value="with">Has a current operator</option>
          <option value="without">No current operator</option>
        </select>
      </div>
      <div className={styles.filterField}>
        <span>Investor</span>
        <select aria-label="Filter by investor" value={filters.investor} onChange={(event) => onChange({ investor: event.target.value })}>
          <option value="">Any</option>
          <option value="any">Has investors</option>
          <option value="none">No investors</option>
          {investorOptions.length > 0 && <optgroup label="Investor">{investorOptions.map((name) => <option key={name} value={name}>{name}</option>)}</optgroup>}
        </select>
      </div>
      <button type="button" className={styles.filterClear} disabled={activeCount === 0} onClick={() => onChange(NO_COMPANY_FILTERS)}>Clear filters</button>
    </Dropdown>
  );
}
