export type OrganizationType = "search_fund" | "operating_company" | "investor";

export type OrganizationRecord = {
  id: string;
  name: string;
  organization_type: OrganizationType;
  parent_organization_id?: string | null;
  industry?: string | null;
  website?: string | null;
  headquarters?: string | null;
  headquarters_display?: string | null;
  status?: string;
  /** Set only by the acquisition workflow — never directly editable. */
  acquired_on?: string | null;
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
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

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
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Could not add this role.");
  }
  return response.json();
}

export async function deleteOrganizationRole(roleId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations/roles/${roleId}`, { method: "DELETE" });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Could not remove this role.");
  }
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

export async function createOrganization(name: string, type: OrganizationType): Promise<OrganizationRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/organizations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, organization_type: type }),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not create organization.");
  }
  return response.json();
}

export async function updateOrganization(
  organizationId: string,
  payload: { name?: string; website?: string | null; industry?: string | null; headquarters?: string | null; status?: string },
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
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not update organization.");
  }
  return response.json();
}
