import { API_UNREACHABLE_MESSAGE } from "@/lib/api";

import { OpportunityFormValues, OpportunityRecord } from "./types";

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
    throw new Error(API_UNREACHABLE_MESSAGE);
  }
  if (!response.ok) throw new Error(await errorMessage(response, fallback));
  return response;
}

export async function fetchOpportunities(fundOrganizationId: string, signal?: AbortSignal): Promise<OpportunityRecord[]> {
  const response = await request(
    `/api/search-funds/${fundOrganizationId}/opportunities`,
    { signal },
    "Could not load the deal pipeline.",
  );
  return response.json();
}

export async function createOpportunity(fundOrganizationId: string, values: OpportunityFormValues): Promise<OpportunityRecord> {
  const response = await request(
    `/api/search-funds/${fundOrganizationId}/opportunities`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not record this opportunity.",
  );
  return response.json();
}

export async function updateOpportunity(opportunityId: string, values: Partial<OpportunityFormValues>): Promise<OpportunityRecord> {
  const response = await request(
    `/api/opportunities/${opportunityId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not update this opportunity.",
  );
  return response.json();
}

export async function deleteOpportunity(opportunityId: string): Promise<void> {
  await request(`/api/opportunities/${opportunityId}`, { method: "DELETE" }, "Could not delete this opportunity.");
}
