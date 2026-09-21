import { PeopleResponse, PersonFormValues, PersonRecord } from "./types";

export type PeopleSort =
  | "newest"
  | "oldest"
  | "name_asc"
  | "name_desc"
  | "email_asc"
  | "email_desc"
  | "country_asc"
  | "country_desc"
  | "prospect_score_asc"
  | "prospect_score_desc"
  | "lifecycle_stage_asc"
  | "lifecycle_stage_desc";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function peopleUrl(page: number, pageSize: number, query: string, lifecycleStage: string, sort: PeopleSort) {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (query.trim()) params.set("q", query.trim());
  if (lifecycleStage) params.set("lifecycle_stage", lifecycleStage);
  params.set("sort", sort);
  return `${apiUrl}/api/people?${params.toString()}`;
}

export async function fetchPeople(
  page: number,
  pageSize: number,
  query: string,
  lifecycleStage: string,
  sort: PeopleSort,
  signal?: AbortSignal,
): Promise<PeopleResponse> {
  const response = await fetch(peopleUrl(page, pageSize, query, lifecycleStage, sort), { signal });
  if (!response.ok) throw new Error("Could not load people.");
  return response.json();
}

export async function savePerson(
  values: PersonFormValues,
  personId?: string,
): Promise<PersonRecord> {
  const payload = {
    ...values,
    prospect_score: values.prospect_score ? Number(values.prospect_score) : null,
    linkedin_url: values.linkedin_url || null,
    email: values.email || null,
    mba_school: values.mba_school || null,
    country: values.country || null,
  };
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people${personId ? `/${personId}` : ""}`, {
      method: personId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not save person.");
  }
  return response.json();
}

export type NewPersonRole = { organization_id: string; role_type: string };

export type NewPersonPayload = {
  first_name: string;
  last_name: string;
  email?: string | null;
  linkedin_url?: string | null;
  lifecycle_stage: string;
  prospect_score?: number | null;
  lead_source?: string | null;
  country?: string | null;
  endurance_leads?: string[] | null;
  endurance_backed?: boolean;
  mba_school?: string | null;
  undergrad_school?: string | null;
  graduation_year?: number | null;
  roles?: NewPersonRole[];
};

export async function createPerson(payload: NewPersonPayload): Promise<PersonRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not create person.");
  }
  return response.json();
}

export async function deletePerson(personId: string): Promise<void> {
  const response = await fetch(`${apiUrl}/api/people/${personId}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete person.");
}

export async function bulkDeletePeople(personIds: string[]): Promise<number> {
  const response = await fetch(`${apiUrl}/api/people/bulk`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ person_ids: personIds }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not delete people.");
  }
  const result: { deleted_count: number } = await response.json();
  return result.deleted_count;
}
