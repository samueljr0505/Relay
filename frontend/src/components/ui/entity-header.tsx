import { ReactNode } from "react";

import { cx } from "@/lib/cx";

import styles from "./entity-header.module.css";

type EntityHeaderProps = {
  /** Initials or an icon shown in the logo tile. */
  logo: ReactNode;
  /** `round` for people, `square` for organizations. */
  logoShape?: "round" | "square";
  /** Small uppercase record type above the title ("Operating company"). */
  eyebrow: string;
  title: string;
  /** Pills beside the title (stage, status). */
  badges?: ReactNode;
  /** The one-line summary under the title. */
  context?: ReactNode;
  /** Optional secondary row (contact details). */
  meta?: ReactNode;
  actions: ReactNode;
};

/** Identity block at the top of every record page: logo tile, title, context line and the page actions. */
export function EntityHeader({ logo, logoShape = "square", eyebrow, title, badges, context, meta, actions }: EntityHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={cx(styles.logo, styles[logoShape])} aria-hidden="true">{logo}</div>
      <div className={styles.identity}>
        <span className={styles.eyebrow}>{eyebrow}</span>
        <div className={styles.titleLine}>
          <h1>{title}</h1>
          {badges}
        </div>
        {context && <p className={styles.context}>{context}</p>}
        {meta && <div className={styles.meta}>{meta}</div>}
      </div>
      <div className={styles.actions}>{actions}</div>
    </header>
  );
}
