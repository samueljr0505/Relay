"use client";

import { SignedInMember } from "@/features/workspace/api";
import { cx } from "@/lib/cx";
import { initialsOf } from "@/lib/initials";

import { AccountMenu } from "./account-menu";
import { View } from "./crm-workspace-model";
import { Icon, IconName } from "./workspace-icon";
import styles from "./workspace-shell.module.css";

export type NavigationItem = { view: View; label: string; icon: IconName };

export function WorkspaceSidebar({
  items,
  view,
  collapsed,
  workspaceName,
  member,
  onToggleCollapsed,
  onSelect,
}: {
  items: NavigationItem[];
  view: View;
  collapsed: boolean;
  workspaceName: string | null;
  member: SignedInMember | null;
  onToggleCollapsed: () => void;
  onSelect: (view: View) => void;
}) {
  return (
    <aside className={cx(styles.sidebar, collapsed && styles.collapsed)}>
      <button className={styles.sidebarToggle} onClick={onToggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
        <Icon name="chevronRight" size={13} />
      </button>
      <div className={styles.brand}>
        <span className={styles.brandMark}><span /></span>
        <span className={styles.brandName}>Relay</span>
      </div>
      <div className={styles.workspaceCard}>
        <span className={styles.workspaceAvatar}>{initialsOf(workspaceName ?? "Relay")}</span>
        <span className={styles.workspaceText}>
          <strong>{workspaceName ?? "Relay"}</strong>
          <span>Workspace</span>
        </span>
      </div>
      <nav className={styles.navigation} aria-label="Main navigation">
        <span className={styles.navLabel}>Workspace</span>
        {items.map((item) => (
          <button key={item.label} className={cx(styles.navItem, item.view === view && styles.active)} onClick={() => onSelect(item.view)} title={collapsed ? item.label : undefined}>
            <Icon name={item.icon} size={18} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className={styles.sidebarFooter}>
        <AccountMenu workspaceName={workspaceName} member={member} />
      </div>
    </aside>
  );
}
