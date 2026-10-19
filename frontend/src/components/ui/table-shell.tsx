import { ReactNode } from "react";

import { Icon } from "@/components/workspace-icon";
import { cx } from "@/lib/cx";

import styles from "./table-shell.module.css";

/** The bordered card a table lives in: toolbar on top, table, footer below. */
export function TableShell({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx(styles.shell, className)}>{children}</section>;
}

/** Search box on the left; `children` (filters, selection actions) on the right. */
export function TableToolbar({ search, children }: { search: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.toolbar}>
      {search}
      <div className={styles.actions}>{children}</div>
    </div>
  );
}

export function SearchInput({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <label className={styles.search}>
      <Icon name="search" size={15} />
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}
