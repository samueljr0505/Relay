import { CommitmentStatus } from "@/features/search-funds/types";

export type InvestmentRecord = {
  id: string;
  investor_organization_id: string;
  investor_organization_name: string;
  recipient_organization_id: string;
  investment_type: string | null;
  /** Decimal on the backend, serialized as a string (e.g. "50000.00") to preserve precision. */
  amount: string | null;
  ownership_percentage: string | null;
  invested_at: string | null;
  status: CommitmentStatus | null;
  notes: string | null;
  created_by_id: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type InvestmentFormValues = {
  investor_organization_id: string;
  investment_type: string | null;
  amount: number | null;
  ownership_percentage: number | null;
  invested_at: string | null;
  status: CommitmentStatus | null;
  notes: string | null;
  created_by_id?: string | null;
};
