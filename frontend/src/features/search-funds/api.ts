import { phaseForStatus, SearchFundFormValues, SearchFundRecord } from "./types";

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

export async function fetchSearchFunds(signal?: AbortSignal): Promise<SearchFundRecord[]> {
  const response = await request(`${apiUrl}/api/search-funds`, { signal }, "Could not load search funds.");
  return response.json();
}

/** Create sends only what the user filled in; edit also sends `operating_company_id` (null detaches). */
export async function saveSearchFund(values: SearchFundFormValues, organizationId?: string): Promise<SearchFundRecord> {
  const body: Record<string, unknown> = {
    name: values.name.trim(),
    website: values.website?.trim() || null,
    industry: values.industry?.trim() || null,
    headquarters: values.headquarters?.trim() || null,
    search_type: values.search_type,
    search_start_date: values.search_start_date || null,
    target_industries: values.target_industries,
    target_geographies: values.target_geographies,
    target_revenue_min: values.target_revenue_min,
    target_revenue_max: values.target_revenue_max,
    target_ebitda_min: values.target_ebitda_min,
    target_ebitda_max: values.target_ebitda_max,
    gap_search_fund: values.gap_search_fund,
    commitment_status: values.commitment_status,
  };
  if (values.status) body.phase = phaseForStatus(values.status);
  if (organizationId || values.operating_company_id) body.operating_company_id = values.operating_company_id;

  const response = await request(
    organizationId ? `${apiUrl}/api/search-funds/${organizationId}` : `${apiUrl}/api/search-funds`,
    {
      method: organizationId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    "Could not save the search fund.",
  );
  return response.json();
}

export async function bulkDeleteSearchFunds(organizationIds: string[]): Promise<number> {
  const response = await request(
    `${apiUrl}/api/search-funds/bulk`,
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organization_ids: organizationIds }),
    },
    "Could not delete search funds.",
  );
  const result: { deleted_count: number } = await response.json();
  return result.deleted_count;
}
