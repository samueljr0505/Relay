import { SearchFundFormValues, SearchFundRecord } from "./types";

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

/** Generic save edits descriptive fund information only. Status (phase) and the operating company
 * link are changed exclusively through the acquisition/close-search workflows, never here — see
 * `closeSearchFund` and the Record Acquisition flow on the Person side. */
export async function saveSearchFund(values: SearchFundFormValues, organizationId?: string): Promise<SearchFundRecord> {
  const body: Record<string, unknown> = {
    name: values.name.trim(),
    website: values.website?.trim() || null,
    headquarters: values.headquarters?.trim() || null,
    headquarters_city: values.headquarters_city?.trim() || null,
    headquarters_state_region: values.headquarters_state_region?.trim() || null,
    headquarters_country: values.headquarters_country?.trim() || null,
    search_type: values.search_type,
    search_start_date: values.search_start_date || null,
    target_industries: values.target_industries,
    target_geographies: values.target_geographies,
    target_revenue_min: values.target_revenue_min,
    target_revenue_max: values.target_revenue_max,
    target_ebitda_min: values.target_ebitda_min,
    target_ebitda_max: values.target_ebitda_max,
    gap_search_fund: values.gap_search_fund,
  };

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

/** Marks a search as ended without an acquisition — a deliberate workflow action, not a generic
 * status edit (see the backend guard on PATCH /search-funds that blocks setting phase directly).
 * Also returns any current searchers at the fund to the prospect pool. */
export async function concludeSearch(
  organizationId: string,
  values: { effective_on: string | null; reason: string | null; notes: string | null; actor_id: string | null },
): Promise<SearchFundRecord> {
  const response = await request(
    `${apiUrl}/api/search-funds/${organizationId}/conclude`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not conclude the search.",
  );
  return response.json();
}

/** Records or corrects the date a concluded search ended; carries through to the searchers the
 * conclusion returned to the prospect pool. */
export async function updateConclusionDate(organizationId: string, effectiveOn: string): Promise<SearchFundRecord> {
  const response = await request(
    `${apiUrl}/api/search-funds/${organizationId}/conclusion`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ effective_on: effectiveOn }),
    },
    "Could not save the conclusion date.",
  );
  return response.json();
}

/** Attaches an operating company to this fund directly — not through any one searcher's own
 * transition, since a fund can't own a company while one of its searchers is still just searching:
 * every current searcher there becomes an operator of the new company automatically. */
export async function addPortfolioCompany(
  organizationId: string,
  values: { operating_company_id: string; effective_on: string | null; actor_id: string | null },
): Promise<SearchFundRecord> {
  const response = await request(
    `${apiUrl}/api/search-funds/${organizationId}/portfolio-companies`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not add this portfolio company.",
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
