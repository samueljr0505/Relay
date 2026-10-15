"use client";

import { ReactNode, useState } from "react";

import Dropdown from "@/components/dropdown";
import { StagePill } from "@/components/ui/stage-pill";
import { FundStatus, FUND_STATUS_TONE } from "@/features/search-funds/types";
import { PEOPLE_PAGE_SIZE_OPTIONS } from "@/features/people/use-people";
import { cx } from "@/lib/cx";

import { columnSlug, Row, stageTone, titleCase, View } from "./crm-workspace-model";
import styles from "./crm-workspace.module.css";
import { Icon } from "./workspace-icon";

export type ColumnSort = { active: boolean; arrow: "↑" | "↓" | "↕" };

function CellLines({ value }: { value: string }) {
  return value.split("\n").map((line) => <span className={styles.cellLine} key={line}>{line}</span>);
}

function Placeholder() {
  return <span className={cx(styles.cellLine, styles.placeholder)}>—</span>;
}

export function renderPeopleCell(row: Row, value: string, column: string): ReactNode {
  if (value === "—") return <Placeholder />;
  if (column === "ETA Stage") return <StagePill tone={stageTone(value)}>{titleCase(value)}</StagePill>;
  if (column === "Prospect Score") {
    const [score, max] = value.split(" / ");
    const accent = stageTone(row.values[2] ?? "") !== "prospect";
    return <><span className={cx(styles.scoreValue, accent && styles.accent)}>{score}</span><span className={styles.scoreSuffix}>/ {max}</span></>;
  }
  return <CellLines value={value} />;
}

export function renderFundCell(value: string, column: string): ReactNode {
  if (value === "—") return <Placeholder />;
  if (column === "Status") return <StagePill tone={FUND_STATUS_TONE[value as FundStatus] ?? "prospect"}>{value}</StagePill>;
  return <CellLines value={value} />;
}

export function renderPlainCell(value: string): ReactNode {
  return <CellLines value={value} />;
}

function isAccentCell(view: View, column: string, value: string, index: number) {
  if (view === "people") return column === "LinkedIn" || ((column === "Search Fund" || column === "Operating Co") && value !== "—");
  return view === "companies" ? index <= 1 : index === 1 || index === 2;
}

export function WorkspaceTable({
  view,
  columns,
  isColumnVisible,
  rows,
  selectedIds,
  allSelected,
  selectAllLabel,
  onToggleAll,
  onToggleRow,
  onOpenRow,
  sortFor,
  onSort,
  renderCell,
  rowActions,
}: {
  view: View;
  columns: string[];
  isColumnVisible: (index: number) => boolean;
  rows: Row[];
  selectedIds: string[];
  allSelected: boolean;
  selectAllLabel: string;
  onToggleAll: () => void;
  onToggleRow: (id: string) => void;
  onOpenRow: (id: string) => void;
  /** How a column's sort arrow looks, or null when the column cannot be sorted. */
  sortFor: (column: string) => ColumnSort | null;
  onSort: (column: string) => void;
  renderCell: (row: Row, value: string, column: string) => ReactNode;
  /** The row's menu items; call `close` when one is chosen. */
  rowActions: (row: Row, close: () => void) => ReactNode;
}) {
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const displayedColumns = columns.filter((_, index) => isColumnVisible(index));
  const slugged = view === "people" || view === "funds";

  return (
    <div className={styles.tableScroll}>
      <table>
        <thead>
          <tr>
            <th className={styles.checkCol}>
              <input className={styles.tableCheckbox} type="checkbox" checked={allSelected} onChange={onToggleAll} aria-label={selectAllLabel} />
            </th>
            {displayedColumns.map((column) => {
              const sort = sortFor(column);
              return (
                <th key={column} data-col={slugged ? columnSlug(column) : undefined}>
                  {column}
                  {sort && (
                    <button type="button" className={cx(styles.sortArrow, sort.active && styles.active)} onClick={() => onSort(column)} aria-label={`Sort by ${column}`}>
                      {sort.arrow}
                    </button>
                  )}
                </th>
              );
            })}
            <th className={styles.actionsCol}><span className="visually-hidden">Row actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id ?? row.name}>
              <td className={styles.checkCol}>
                {row.id ? (
                  <input className={styles.tableCheckbox} type="checkbox" checked={selectedIds.includes(row.id)} onChange={() => onToggleRow(row.id!)} aria-label={`Select ${row.name}`} />
                ) : (
                  <span className={styles.checkbox} />
                )}
              </td>
              <td className={cx(styles.primaryCell, row.id && styles.clickable)} onClick={() => { if (row.id) onOpenRow(row.id); }}>
                <span className={styles.personAvatar} style={{ background: row.color }}>{row.initials ?? row.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span>
                <strong title={row.name}>{row.name}</strong>
                {view !== "people" && <Icon name="chevronRight" size={14} />}
                {row.stage && <small>{row.stage}</small>}
              </td>
              {row.values.map((value, index) => {
                const column = columns[index + 1];
                if (!isColumnVisible(index + 1)) return null;
                return (
                  <td key={`${row.id ?? row.name}-${index}`} data-col={slugged ? columnSlug(column) : undefined} className={isAccentCell(view, column, value, index) ? styles.accentCell : undefined}>
                    {renderCell(row, value, column)}
                  </td>
                );
              })}
              <td className={styles.actionsCell}>
                {row.id && (
                  <Dropdown
                    variant="icon"
                    label={<span className={styles.rowMenuDots}>···</span>}
                    open={openRowMenuId === row.id}
                    onToggle={() => setOpenRowMenuId((current) => (current === row.id ? null : row.id!))}
                    onDismiss={() => setOpenRowMenuId(null)}
                    menuClassName={styles.rowActionsMenu}
                  >
                    {rowActions(row, () => setOpenRowMenuId(null))}
                  </Dropdown>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TablePager({
  page,
  pageSize,
  pageCount,
  hasNext,
  shownCount,
  total,
  noun,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  pageCount: number;
  hasNext: boolean;
  shownCount: number;
  total: string;
  noun: string;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  const first = shownCount ? (page - 1) * pageSize + 1 : 0;
  return (
    <footer className={styles.dataFooter}>
      <span>Showing <b>{first}–{(page - 1) * pageSize + shownCount}</b> of {total} {noun}</span>
      <label className={styles.perPage}>
        Per page:{" "}
        <select value={pageSize} onChange={(event) => onPageSize(Number(event.target.value))}>
          {PEOPLE_PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <div className={styles.pager}>
        <button disabled={page === 1} onClick={() => onPage(Math.max(1, page - 1))}>‹</button>
        {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
          <button key={number} className={number === page ? styles.current : undefined} onClick={() => onPage(number)}>{number}</button>
        ))}
        <button disabled={!hasNext} onClick={() => onPage(page + 1)}>›</button>
      </div>
    </footer>
  );
}
