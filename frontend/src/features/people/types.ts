export type LifecycleStage = "prospect" | "searcher" | "operator" | "exited_operator";

/** One stretch of time in a lifecycle stage. A person's periods, in `sequence` order, are their history. */
export type LifecyclePeriod = {
  id: string;
  sequence: number;
  stage: LifecycleStage;
  /** Search fund for a searcher; operating company for an operator or exited operator; null for a prospect. */
  organization_id: string | null;
  organization_name: string | null;
  prospect_score: number | null;
  /** ISO dates (YYYY-MM-DD). Null means unknown. */
  started_on: string | null;
  ended_on: string | null;
  is_current: boolean;
  note: string | null;
  created_at: string;
};

export type PersonRole = {
  organization_id: string;
  role_type: string;
  title: string | null;
  organization_name: string;
};

export type PersonRecord = {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  linkedin_url: string | null;
  mba_school: string | null;
  undergrad_school: string | null;
  graduation_year: number | null;
  country: string | null;
  /** Stage of the current lifecycle period. Only null if the history is missing, which the API prevents. */
  lifecycle_stage: LifecycleStage | null;
  /** Score on the current period; only prospects have one. */
  prospect_score: number | null;
  lead_source: string | null;
  endurance_leads: string[] | null;
  endurance_backed: boolean;
  /** Non-lifecycle affiliations (advisor, investor, ...). Searcher/operator live in `lifecycle`. */
  roles: PersonRole[];
  /** Full lifecycle history, oldest first. */
  lifecycle: LifecyclePeriod[];
};

export type PeopleResponse = {
  items: PersonRecord[];
  total: number;
  lifecycle_counts: Record<string, number>;
  page: number;
  page_size: number;
  has_next: boolean;
};

export type PersonFormValues = {
  first_name: string;
  last_name: string;
  email: string;
  linkedin_url: string;
  mba_school: string;
  country: string;
  prospect_score: string;
};
