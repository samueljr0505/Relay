export type OrganizationType = "search_fund" | "operating_company" | "investor";

export type OrganizationRecord = {
  id: string;
  name: string;
  organization_type: OrganizationType;
  parent_organization_id?: string | null;
  industry?: string | null;
  /** Free-text description beneath the controlled sector. */
  industry_detail?: string | null;
  website?: string | null;
  headquarters?: string | null;
  headquarters_city?: string | null;
  headquarters_state_region?: string | null;
  headquarters_country?: string | null;
  headquarters_display?: string | null;
  status?: string;
  /** Set only by the acquisition workflow — never directly editable. */
  acquired_on?: string | null;
  exited_on?: string | null;
};

export type RoleType = "investor" | "advisor" | "board_member" | "broker" | "lender" | "other";

export type OrganizationRoleRecord = {
  id: string;
  person_id: string;
  person_name: string;
  role_type: RoleType;
  title: string | null;
  starts_at: string | null;
  ends_at: string | null;
  /** False once the seat's end date has passed; the record is kept as history. */
  is_current: boolean;
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** FastAPI returns a string `detail` for domain errors and an array of field errors for validation failures. */
async function errorMessage(response: Response, fallback: string): Promise<string> {
  const detail = (await response.json().catch(() => null))?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string") return detail[0].msg;
  return fallback;
}

export async function fetchOrganizations(type: OrganizationType): Promise<OrganizationRecord[]> {
  const response = await fetch(`${apiUrl}/api/organizations?organization_type=${type}`);
  if (!response.ok) throw new Error("Could not load organizations.");
  return response.json();
}

export async function fetchOrganization(organizationId: string): Promise<OrganizationRecord> {
  const response = await fetch(`${apiUrl}/api/organizations/${organizationId}`);
  if (!response.ok) throw new Error("Could not load this organization.");
  return response.json();
}

/** Who has a non-lifecycle affiliation here (e.g. board member, advisor). */
export async function fetchOrganizationRoles(organizationId: string): Promise<OrganizationRoleRecord[]> {
  const response = await fetch(`${apiUrl}/api/organizations/${organizationId}/roles`);
  if (!response.ok) throw new Error("Could not load this organization's roles.");
  return response.json();
}

export type OrganizationRoleFormValues = {
  person_id: string;
  role_type: RoleType;
  title: string | null;
  starts_at: string | null;
  ends_at: string | null;
};

export async function createOrganizationRole(organizationId: string, values: OrganizationRoleFormValues): Promise<OrganizationRoleRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations/${organizationId}/roles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not add this role."));
  return response.json();
}

export async function updateOrganizationRole(
  roleId: string,
  values: { title?: string | null; starts_at?: string | null; ends_at?: string | null },
): Promise<OrganizationRoleRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations/roles/${roleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not update this board seat."));
  return response.json();
}

export async function deleteOrganizationRole(roleId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations/roles/${roleId}`, { method: "DELETE" });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not remove this role."));
}

export async function deleteOrganization(organizationId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations/${organizationId}`, { method: "DELETE" });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not delete this organization.");
  }
}

/** What can be set when an organization is created, beyond its name and type. */
export type OrganizationCreateExtras = {
  industry?: string;
  website?: string;
  headquarters_city?: string;
  headquarters_state_region?: string;
  headquarters_country?: string;
};

export async function createOrganization(
  name: string,
  type: OrganizationType,
  extras: OrganizationCreateExtras & { confirm_duplicate?: boolean } = {},
): Promise<OrganizationRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, organization_type: type, ...extras }),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not create organization."));
  return response.json();
}

export async function updateOrganization(
  organizationId: string,
  payload: {
    name?: string;
    website?: string | null;
    industry?: string | null;
    industry_detail?: string | null;
    headquarters?: string | null;
    headquarters_city?: string | null;
    headquarters_state_region?: string | null;
    headquarters_country?: string | null;
    status?: string;
  },
): Promise<OrganizationRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations/${organizationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not update organization."));
  return response.json();
}

export type InvestorMatch = { id: string; name: string; website: string | null };

/** Existing investors with the same normalized name or website domain — never merged, only flagged. */
export async function fetchInvestorMatches(name: string, website?: string, signal?: AbortSignal): Promise<InvestorMatch[]> {
  const params = new URLSearchParams({ name });
  if (website) params.set("website", website);
  const response = await fetch(`${apiUrl}/api/organizations/investor-matches?${params}`, { signal });
  if (!response.ok) return [];
  return response.json();
}
