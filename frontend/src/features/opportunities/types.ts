export type OpportunityStage =
  | "sourced"
  | "contacted"
  | "engaged"
  | "qualified"
  | "indication_submitted"
  | "under_loi"
  | "due_diligence"
  | "closed"
  | "passed";

export type OpportunitySource = "proprietary" | "broker" | "referral" | "cold_outreach" | "inbound" | "other";

export const OPPORTUNITY_STAGE_LABELS: Record<OpportunityStage, string> = {
  sourced: "Sourced",
  contacted: "Contacted",
  engaged: "Engaged",
  qualified: "Qualified",
  indication_submitted: "Indication Submitted",
  under_loi: "Under LOI",
  due_diligence: "Due Diligence",
  closed: "Closed",
  passed: "Passed",
};

export const OPPORTUNITY_SOURCE_LABELS: Record<OpportunitySource, string> = {
  proprietary: "Proprietary",
  broker: "Broker",
  referral: "Referral",
  cold_outreach: "Cold Outreach",
  inbound: "Inbound",
  other: "Other",
};

export type OpportunityRecord = {
  id: string;
  search_fund_organization_id: string;
  target_company_id: string;
  target_company_name: string;
  owner_person_id: string | null;
  owner_person_name: string | null;
  stage: OpportunityStage;
  source: OpportunitySource;
  proprietary: boolean;
  /** Decimal fields come back from the backend as strings (e.g. "4500000.00") to preserve precision. */
  purchase_price: string | null;
  ebitda: string | null;
  sde: string | null;
  purchase_multiple: string | null;
  target_close_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type OpportunityFormValues = {
  target_company_id: string;
  owner_person_id: string | null;
  stage: OpportunityStage;
  source: OpportunitySource;
  proprietary: boolean;
  purchase_price: number | null;
  ebitda: number | null;
  sde: number | null;
  purchase_multiple: number | null;
  target_close_date: string | null;
  notes: string | null;
};
