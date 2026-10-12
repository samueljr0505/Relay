import { ReactNode } from "react";

import { cx } from "@/lib/cx";

import styles from "./stage-pill.module.css";

/** Rounded label with a colored dot. `tone` is a lifecycle tone ("prospect", "searcher",
 * "operator", "exited", "investor"); fund statuses map onto the same tones (`FUND_STATUS_TONE`). */
export function StagePill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className={cx(styles.pill, styles[tone])}>
      <i />
      {children}
    </span>
  );
}
