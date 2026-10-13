export type SearchType = "traditional" | "self_funded";

export type CommitmentStatus = "qualified" | "accepted" | "committed" | "invested" | "passed" | "rejected";

export type SearchPhase = "pre_search" | "searching" | "under_loi" | "acquired" | "operating" | "exited" | "closed";

/** The three states the Search Funds page shows; each groups several backend phases. */
export type FundStatus = "Searching" | "Acquired" | "Concluded";

export const FUND_PHASE_LABEL: Record<SearchPhase, string> = {
  pre_search: "Pre-Search",
  searching: "Searching",
  under_loi: "Under LOI",
  acquired: "Acquired",
  operating: "Operating",
  exited: "Exited",
  closed: "Closed",
};

export type Searcher = { person_id: string; name: string };

/** An operating company this fund acquired, with its current ownership stake if one's on file. */
export type PortfolioCompany = {
  organization_id: string;
  name: string;
  industry: string | null;
  /** When this company became a child of this fund (the acquisition date) — distinct from
   * ownership_effective_from, which is about a separately-recorded ownership stake. */
  acquired_on: string | null;
  ownership_percentage: string | null;
  ownership_effective_from: string | null;
};

export type SearchFundRecord = {
  organization_id: string;
  name: string;
  website: string | null;
  /** Free-text, kept for records entered before structure existed. Prefer headquarters_display. */
  headquarters: string | null;
  headquarters_city: string | null;
  headquarters_state_region: string | null;
  headquarters_country: string | null;
  /** The structured fields, joined, when any is set; otherwise the free-text `headquarters` above. */
  headquarters_display: string | null;
  status: string;
  search_type: SearchType | null;
  phase: SearchPhase;
  search_start_date: string | null;
  search_end_date: string | null;
  /** What the fund is looking to buy. Revenue/EBITDA are Decimal on the backend, which FastAPI
   * serializes as a JSON string (e.g. "2000000.00") to preserve precision — parse before doing
   * arithmetic or calling toLocaleString(). */
  target_industries: string[] | null;
  target_geographies: string[] | null;
  target_revenue_min: string | null;
  target_revenue_max: string | null;
  target_ebitda_min: string | null;
  target_ebitda_max: string | null;
  gap_search_fund: boolean;
  /** Derived from the workspace's own investment row for this fund, if any — not independently settable.
   * See Search Capital & Investors. */
  commitment_status: CommitmentStatus | null;
  /** Every operating company this fund has acquired — usually zero or one, but a sponsor
   * structure can have several. */
  portfolio_companies: PortfolioCompany[];
  searchers: Searcher[];
  /** Names of organizations with an investment in this fund; empty until investments are recorded. */
  investors: string[];
  investor_count: number;
  /** null (not "0") when no investment has a known amount — never implies a total that isn't real. */
  known_investment_amount: string | null;
  /** True when a real Investment row comes from the workspace's own firm (`is_home_firm`). The field keeps the first workspace's name; the UI labels it with the workspace name. */
  backed_by_home_firm: boolean;
  created_at: string;
  updated_at: string;
};

export type SearchFundFormValues = {
  name: string;
  website: string | null;
  headquarters: string | null;
  headquarters_city: string | null;
  headquarters_state_region: string | null;
  headquarters_country: string | null;
  search_type: SearchType | null;
  search_start_date: string | null;
  target_industries: string[];
  target_geographies: string[];
  target_revenue_min: number | null;
  target_revenue_max: number | null;
  target_ebitda_min: number | null;
  target_ebitda_max: number | null;
  gap_search_fund: boolean;
};

export const SEARCH_TYPE_LABELS: Record<SearchType, string> = {
  traditional: "Traditional",
  self_funded: "Self-Funded",
};

export const COMMITMENT_STATUS_LABELS: Record<CommitmentStatus, string> = {
  qualified: "Qualified",
  accepted: "Accepted",
  committed: "Committed",
  invested: "Invested",
  passed: "Passed",
  rejected: "Rejected",
};

const STATUS_BY_PHASE: Record<SearchPhase, FundStatus> = {
  pre_search: "Searching",
  searching: "Searching",
  under_loi: "Searching",
  acquired: "Acquired",
  operating: "Acquired",
  exited: "Concluded",
  closed: "Concluded",
};

/** Reuses the People stage-pill tones so a fund's Status pill matches the same visual language:
 * Searching feels like an in-progress Searcher, Acquired like a landed Operator, Concluded like
 * a closed-out Exited Operator. */
export const FUND_STATUS_TONE: Record<FundStatus, string> = {
  Searching: "searcher",
  Acquired: "operator",
  Concluded: "exited",
};

export const fundStatus = (phase: SearchPhase): FundStatus => STATUS_BY_PHASE[phase];
