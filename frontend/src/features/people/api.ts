import { PeopleResponse, PersonFormValues, PersonRecord } from "./types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function peopleUrl(page: number, pageSize: number, query: string, lifecycleStage: string) {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (query.trim()) params.set("q", query.trim());
  if (lifecycleStage) params.set("lifecycle_stage", lifecycleStage);
  return `${apiUrl}/api/people?${params.toString()}`;
}

export async function fetchPeople(
  page: number,
  pageSize: number,
  query: string,
  lifecycleStage: string,
  signal?: AbortSignal,
): Promise<PeopleResponse> {
  const response = await fetch(peopleUrl(page, pageSize, query, lifecycleStage), { signal });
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
  const response = await fetch(`${apiUrl}/api/people${personId ? `/${personId}` : ""}`, {
    method: personId ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not save person.");
  }
  return response.json();
}
