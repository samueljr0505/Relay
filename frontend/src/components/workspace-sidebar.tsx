"use client";

import { cx } from "@/lib/cx";

import { View } from "./crm-workspace-model";
import styles from "./crm-workspace.module.css";
import { Icon, IconName } from "./workspace-icon";

export type NavigationItem = { view: View; label: string; icon: IconName };

export function WorkspaceSidebar({
  items,
  view,
  collapsed,
  onToggleCollapsed,
  onSelect,
}: {
  items: NavigationItem[];
  view: View;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSelect: (view: View) => void;
}) {
  return (
    <aside className={cx(styles.sidebar, collapsed && styles.collapsed)}>
      <button className={styles.sidebarToggle} onClick={onToggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
        <Icon name="chevronRight" size={13} />
      </button>
      <p className={styles.sideLabel}>INTELLIGENCE & PIPELINE</p>
      <nav>
        {items.map((item) => (
          <button key={item.label} className={cx(styles.sideLink, item.view === view && styles.active)} onClick={() => onSelect(item.view)} title={collapsed ? item.label : undefined}>
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className={styles.sideFooter}>
        <span className={styles.sideFooterIcon}>♡</span>
        <span>Pipeline Shortcuts</span>
        <kbd>⌘P</kbd>
      </div>
    </aside>
  );
}
