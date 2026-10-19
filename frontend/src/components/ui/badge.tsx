import { ReactNode } from "react";

import { cx } from "@/lib/cx";

import styles from "./badge.module.css";

/** Small rounded label: `neutral` for counts and plain facts, `accent` for a highlighted state. */
export function Badge({ tone = "neutral", dot, children }: { tone?: "neutral" | "accent"; dot?: boolean; children: ReactNode }) {
  return (
    <span className={cx(styles.badge, styles[tone])}>
      {dot && <i />}
      {children}
    </span>
  );
}
