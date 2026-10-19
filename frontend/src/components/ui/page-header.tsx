import { ReactNode } from "react";

import { Icon } from "@/components/workspace-icon";

import styles from "./page-header.module.css";

export type Crumb = { label: string; onClick?: () => void };

/** "CRM › People": every crumb but the last is a link when it has an `onClick`. */
export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav className={styles.breadcrumb} aria-label="Breadcrumb">
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <span className={styles.crumb} key={item.label}>
            {item.onClick && !last ? <button type="button" onClick={item.onClick}>{item.label}</button> : last ? <strong>{item.label}</strong> : <span>{item.label}</span>}
            {!last && <Icon name="chevronRight" size={10} />}
          </span>
        );
      })}
    </nav>
  );
}

/** Page title, one-line description, optional badges beside the title and the page's primary action. */
export function PageHeader({ title, description, badges, action }: { title: string; description?: string; badges?: ReactNode; action?: ReactNode }) {
  return (
    <header className={styles.header}>
      <div>
        <div className={styles.titleLine}>
          <h1>{title}</h1>
          {badges}
        </div>
        {description && <p>{description}</p>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </header>
  );
}
