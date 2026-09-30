export type OrganizationType = "search_fund" | "operating_company" | "investor";

export type OrganizationRecord = {
  id: string;
  name: string;
  organization_type: OrganizationType;
  industry?: string | null;
  website?: string | null;
  headquarters?: string | null;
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
  payload: { name?: string; website?: string | null; industry?: string | null; headquarters?: string | null },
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
