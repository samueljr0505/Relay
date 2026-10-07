export type OwnershipRecord = {
  id: string;
  owner_organization_id: string;
  owner_organization_name: string;
  owned_organization_id: string;
  owned_organization_name: string;
  ownership_type: string;
  /** Decimal on the backend, serialized as a string (e.g. "82.5000") to preserve precision. */
  ownership_percentage: string | null;
  effective_from: string | null;
  effective_to: string | null;
  created_at: string;
  updated_at: string;
};

export type OwnershipFormValues = {
  owned_organization_id: string;
  ownership_type: string;
  ownership_percentage: number | null;
  effective_from: string | null;
  effective_to: string | null;
  /** Closes the company's current stake the day before this one starts, in the same request. */
  replaces_current?: boolean;
};
