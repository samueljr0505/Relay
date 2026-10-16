export type LifecycleStage = "prospect" | "searcher" | "operator" | "exited_operator";

/** One stretch of time in a lifecycle stage. A person's periods, in `sequence` order, are their history. */
export type LifecyclePeriod = {
  id: string;
  sequence: number;
  stage: LifecycleStage;
  /** Search fund for a searcher; operating company for an operator or exited operator; null for a prospect. */
  organization_id: string | null;
  organization_name: string | null;
  /** The organization's industry classification. Meaningful for an operating company; usually null for a search fund. */
  organization_industry: string | null;
  prospect_score: number | null;
  /** ISO dates (YYYY-MM-DD). Null means unknown. */
  started_on: string | null;
  ended_on: string | null;
  is_current: boolean;
  note: string | null;
  created_at: string;
  /** The signed-in team member who recorded this. Null for periods recorded before actor
   * attribution existed, and for the first period of someone added to the CRM. */
  created_by_name: string | null;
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
  phone: string | null;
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
  leads: string[] | null;
  backed_by_home_firm: boolean;
  /** Latest interaction with this person; derived by the API, never stored. Null if none logged. */
  last_contact_at: string | null;
  created_at: string;
  /** Non-lifecycle affiliations (advisor, investor, board member, ...). Searcher/operator live in `lifecycle`. */
  roles: PersonRole[];
  /** Full lifecycle history, oldest first. */
  lifecycle: LifecyclePeriod[];
};

export type InteractionType = "email" | "call" | "meeting" | "note" | "other";

export type TeamMember = {
  id: string;
  name: string;
  email: string | null;
  is_active: boolean;
};

export type Interaction = {
  id: string;
  /** Null for an activity about an organization alone. */
  person_id: string | null;
  person_name: string | null;
  /** Every fund or company this activity concerns — one record, shown in each one's feed. */
  organizations: { id: string; name: string }[];
  interaction_type: InteractionType;
  occurred_at: string;
  summary: string | null;
  logged_by_id: string | null;
  logged_by_name: string | null;
};

export type Employment = {
  id: string;
  person_id: string;
  organization_id: string | null;
  employer_name: string;
  title: string | null;
  starts_on: string | null;
  ends_on: string | null;
};

export type DegreeType = "mba" | "undergrad" | "other";

export type Education = {
  id: string;
  person_id: string;
  degree_type: DegreeType;
  school_name: string | null;
  graduation_year: number | null;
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
