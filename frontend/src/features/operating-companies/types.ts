export type Operator = { person_id: string; name: string };

export type OperatingCompanyRecord = {
  organization_id: string;
  name: string;
  industry: string | null;
  website: string | null;
  headquarters_display: string | null;
  status: string;
  parent_organization_id: string | null;
  parent_organization_name: string | null;
  acquired_on: string | null;
  operators: Operator[];
  investor_count: number;
  endurance_backed: boolean;
  board_member_count: number;
  created_at: string;
  updated_at: string;
};
