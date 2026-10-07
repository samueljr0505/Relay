import { OwnershipFormValues, OwnershipRecord } from "./types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** FastAPI returns a string `detail` for domain errors and an array of field errors for validation failures. */
async function errorMessage(response: Response, fallback: string): Promise<string> {
  const detail = (await response.json().catch(() => null))?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string") return detail[0].msg;
  return fallback;
}

async function request(input: string, init: RequestInit | undefined, fallback: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, fallback));
  return response;
}

export async function fetchOwnership(ownerOrganizationId: string, signal?: AbortSignal): Promise<OwnershipRecord[]> {
  const response = await request(
    `${apiUrl}/api/organizations/${ownerOrganizationId}/ownership`,
    { signal },
    "Could not load ownership stakes.",
  );
  return response.json();
}

export async function createOwnership(ownerOrganizationId: string, values: OwnershipFormValues): Promise<OwnershipRecord> {
  const response = await request(
    `${apiUrl}/api/organizations/${ownerOrganizationId}/ownership`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not record this ownership stake.",
  );
  return response.json();
}

export async function updateOwnership(ownershipId: string, values: Partial<OwnershipFormValues>): Promise<OwnershipRecord> {
  const response = await request(
    `${apiUrl}/api/ownership/${ownershipId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not update this ownership stake.",
  );
  return response.json();
}

export async function deleteOwnership(ownershipId: string): Promise<void> {
  await request(`${apiUrl}/api/ownership/${ownershipId}`, { method: "DELETE" }, "Could not delete this ownership stake.");
}

/** Every stake anyone has held in this organization, newest first — the owned company's own view,
 * so history survives a change of parent. */
export async function fetchOwnershipHistory(ownedOrganizationId: string, signal?: AbortSignal): Promise<OwnershipRecord[]> {
  const response = await request(
    `${apiUrl}/api/organizations/${ownedOrganizationId}/ownership-history`,
    { signal },
    "Could not load ownership history.",
  );
  return response.json();
}
