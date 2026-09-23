import { LifecycleStage } from "./types";

type StageInfo = {
  label: string;
  /** `stage-pill` / `stage-tab` CSS modifier. */
  tone: string;
  /** Organization type the stage is attached to; null for prospects. */
  organizationType: "search_fund" | "operating_company" | null;
};

export const LIFECYCLE_STAGES: Record<LifecycleStage, StageInfo> = {
  prospect: { label: "Prospect", tone: "prospect", organizationType: null },
  searcher: { label: "Searcher", tone: "searcher", organizationType: "search_fund" },
  operator: { label: "Operator", tone: "operator", organizationType: "operating_company" },
  exited_operator: { label: "Exited Operator", tone: "exited", organizationType: "operating_company" },
};

export const LIFECYCLE_STAGE_ORDER: LifecycleStage[] = ["prospect", "searcher", "operator", "exited_operator"];

/**
 * Mirrors `ALLOWED_TRANSITIONS` in backend/app/services/lifecycle.py, which is the source of truth;
 * this copy only decides which choices the UI offers.
 */
export const ALLOWED_TRANSITIONS: Record<LifecycleStage, LifecycleStage[]> = {
  prospect: ["searcher", "operator"],
  searcher: ["operator", "prospect"],
  operator: ["exited_operator"],
  exited_operator: ["searcher", "operator"],
};

/** Today in the user's calendar, as YYYY-MM-DD (not UTC, which can be a day ahead in the evening). */
export function localIsoDate(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** "Mar 2026 – Present", "Unknown – Jan 2024", ... for a period's date range. */
export function formatPeriodRange(startedOn: string | null, endedOn: string | null, isCurrent: boolean): string {
  // Dates are calendar dates; parse as UTC so the month never shifts with the viewer's time zone.
  const format = (value: string | null) => (value ? MONTH_YEAR.format(new Date(`${value}T00:00:00Z`)) : "Unknown");
  return `${format(startedOn)} – ${isCurrent ? "Present" : format(endedOn)}`;
}
