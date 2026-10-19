import { cx } from "@/lib/cx";

import styles from "./status-tabs.module.css";

export type StatusTab = { label: string; count?: string; active: boolean; onSelect: () => void };

/** Underlined view tabs with an optional count pill ("All 12", "Prospects 3"). */
export function StatusTabs({ tabs }: { tabs: StatusTab[] }) {
  return (
    <div className={styles.tabs}>
      {tabs.map((tab) => (
        <button key={tab.label} type="button" className={cx(styles.tab, tab.active && styles.active)} onClick={tab.onSelect}>
          {tab.label}
          {tab.count !== undefined && <span>{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
