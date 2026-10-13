import { OpportunitySource, OpportunityStage } from "@/features/opportunities/types";

export type Operator = { person_id: string; name: string };

/** One stretch someone spent as an operator of the company — current or past. */
export type OperatorPeriod = {
  /** The lifecycle period itself, so its dates can be corrected. */
  period_id: string;
  person_id: string;
  name: string;
  started_on: string | null;
  ended_on: string | null;
  is_current: boolean;
};

/** A search fund's pipeline entry that targets the company. Managed from the fund's Pipeline tab. */
export type CompanyOpportunity = {
  id: string;
  search_fund_organization_id: string;
  search_fund_name: string;
  stage: OpportunityStage;
  source: OpportunitySource;
  proprietary: boolean;
  owner_person_id: string | null;
  owner_person_name: string | null;
  /** Decimal on the backend, serialized as a string. */
  purchase_price: string | null;
  target_close_date: string | null;
  created_at: string;
};

export type OperatingCompanyRecord = {
  organization_id: string;
  name: string;
  industry: string | null;
  industry_detail: string | null;
  website: string | null;
  headquarters_display: string | null;
  status: string;
  parent_organization_id: string | null;
  parent_organization_name: string | null;
  acquired_on: string | null;
  /** When the company exited, if known. Only set while the status is "exited". */
  exited_on: string | null;
  operators: Operator[];
  investor_count: number;
  /** Distinct investor names. Shown only as a count; searched and filtered by name. */
  investors: string[];
  backed_by_home_firm: boolean;
  board_member_count: number;
  /** Current seat holders' names. Shown only as a count; searched by name. */
  board_members: string[];
  created_at: string;
  updated_at: string;
};

/** One thing that happened to the company, projected from the records behind it. */
export type TimelineEvent = {
  kind: string;
  /** ISO date; null when the date was never recorded. */
  occurred_on: string | null;
  title: string;
  detail: string | null;
  person_id: string | null;
  organization_id: string | null;
};
