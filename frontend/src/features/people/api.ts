import { DegreeType, Education, Employment, Interaction, InteractionType, LifecycleStage, PeopleResponse, PersonFormValues, PersonRecord, TeamMember } from "./types";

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
  | "lifecycle_stage_desc"
  | "last_contact_at_asc"
  | "last_contact_at_desc";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** FastAPI returns a string `detail` for domain errors and an array of field errors for validation failures. */
async function errorMessage(response: Response, fallback: string): Promise<string> {
  const detail = (await response.json().catch(() => null))?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string") return detail[0].msg;
  return fallback;
}

export function peopleUrl(page: number, pageSize: number, query: string, lifecycleStage: string, sort: PeopleSort, missingDates = false) {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (query.trim()) params.set("q", query.trim());
  if (lifecycleStage) params.set("lifecycle_stage", lifecycleStage);
  if (missingDates) params.set("missing_dates", "true");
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
  missingDates = false,
): Promise<PeopleResponse> {
  const response = await fetch(peopleUrl(page, pageSize, query, lifecycleStage, sort, missingDates), { signal });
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
    throw new Error(await errorMessage(response, "Could not save person."));
  }
  return response.json();
}

/** Where a new person enters the lifecycle. See `PersonLifecycleCreate` in the backend schemas. */
export type NewPersonLifecycle = {
  stage: LifecycleStage;
  /** Search fund for a searcher; operating company for an operator or exited operator. */
  organization_id?: string | null;
  /** Operators and exited operators only: the search that acquired the company. */
  search_fund_id?: string | null;
  prospect_score?: number | null;
};

export type NewPersonPayload = {
  first_name: string;
  last_name: string;
  email?: string | null;
  phone?: string | null;
  linkedin_url?: string | null;
  lifecycle: NewPersonLifecycle;
  lead_source?: string | null;
  country?: string | null;
  leads?: string[] | null;
  backed_by_home_firm?: boolean;
  mba_school?: string | null;
  undergrad_school?: string | null;
  graduation_year?: number | null;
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
    throw new Error(await errorMessage(response, "Could not create person."));
  }
  return response.json();
}

/** Every field is optional and only sent when present, matching `PersonUpdate` in the backend
 * schemas: an omitted key leaves that field unchanged, `null` clears it (where nullable). */
export type PersonEditPayload = {
  first_name?: string;
  last_name?: string;
  email?: string | null;
  phone?: string | null;
  linkedin_url?: string | null;
  country?: string | null;
  lead_source?: string | null;
  leads?: string[] | null;
  backed_by_home_firm?: boolean;
  /** Only valid while the person is currently a prospect. */
  prospect_score?: number | null;
};

export async function updatePerson(personId: string, payload: PersonEditPayload): Promise<PersonRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people/${personId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not save person."));
  }
  return response.json();
}

export type LifecycleTransitionPayload = {
  stage: LifecycleStage;
  organization_id?: string | null;
  prospect_score?: number | null;
  /** YYYY-MM-DD in the user's local calendar. */
  effective_on?: string | null;
  /** The date genuinely isn't known: record the move undated instead of defaulting to today. */
  date_unknown?: boolean;
  note?: string | null;
  /** Whichever Team Member the CRM is "acting as" — there's no login system to pull this from. */
  actor_id?: string | null;
};

async function postLifecycle(personId: string, action: "transitions" | "undo", body?: Record<string, unknown>): Promise<PersonRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people/${personId}/lifecycle/${action}`, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not update the lifecycle stage."));
  return response.json();
}

/** Closes the person's current stage and opens `payload.stage`, recorded in their history. */
export function transitionLifecycle(personId: string, payload: LifecycleTransitionPayload): Promise<PersonRecord> {
  return postLifecycle(personId, "transitions", payload);
}

/** Reverts the most recent transition, for correcting a mistake. */
export function undoLifecycleTransition(personId: string, actorId?: string | null): Promise<PersonRecord> {
  return postLifecycle(personId, "undo", { actor_id: actorId ?? null });
}

/** Fills in or corrects one stage's dates. Only keys that are present change; `null` means unknown. */
export async function updateLifecyclePeriodDates(
  personId: string,
  periodId: string,
  changes: { started_on?: string | null; ended_on?: string | null },
): Promise<PersonRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people/${personId}/lifecycle/periods/${periodId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, "Could not save these dates."));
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
    throw new Error(await errorMessage(response, "Could not delete people."));
  }
  const result: { deleted_count: number } = await response.json();
  return result.deleted_count;
}

/** Adds the named team members as leads on every listed person, keeping the leads they already have. */
export async function bulkAddPeopleLeads(personIds: string[], leads: string[]): Promise<number> {
  const response = await fetch(`${apiUrl}/api/people/bulk`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ person_ids: personIds, add_leads: leads }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Could not add the leads."));
  const result: { updated_count: number } = await response.json();
  return result.updated_count;
}

/** Sets the same lead source on every listed person, or clears it when blank. */
export async function bulkSetPeopleLeadSource(personIds: string[], leadSource: string | null): Promise<number> {
  const response = await fetch(`${apiUrl}/api/people/bulk/lead-source`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ person_ids: personIds, lead_source: leadSource }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Could not set the lead source."));
  const result: { updated_count: number } = await response.json();
  return result.updated_count;
}

export async function fetchPerson(personId: string): Promise<PersonRecord> {
  const response = await fetch(`${apiUrl}/api/people/${personId}`);
  if (!response.ok) throw new Error("Could not load this person.");
  return response.json();
}

export async function fetchInteractions(personId: string): Promise<Interaction[]> {
  const response = await fetch(`${apiUrl}/api/people/${personId}/interactions`);
  if (!response.ok) throw new Error("Could not load interactions.");
  return response.json();
}

/** Every interaction logged "about" an organization (e.g. a search fund) — the same records
 * shown on each person's own Activity tab, just filtered the other way. */
export async function fetchOrganizationInteractions(organizationId: string): Promise<Interaction[]> {
  const response = await fetch(`${apiUrl}/api/organizations/${organizationId}/interactions`);
  if (!response.ok) throw new Error("Could not load activity.");
  return response.json();
}

export async function fetchEmployment(personId: string): Promise<Employment[]> {
  const response = await fetch(`${apiUrl}/api/people/${personId}/employment`);
  if (!response.ok) throw new Error("Could not load employment history.");
  return response.json();
}

export type EmploymentPayload = {
  employer_name?: string | null;
  organization_id?: string | null;
  title?: string | null;
  /** ISO date (YYYY-MM-DD). */
  starts_on?: string | null;
  ends_on?: string | null;
};

export async function createEmployment(personId: string, payload: EmploymentPayload): Promise<Employment> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people/${personId}/employment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not add this employment record."));
  }
  return response.json();
}

export async function updateEmployment(employmentId: string, payload: EmploymentPayload): Promise<Employment> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/employment/${employmentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not save this employment record."));
  }
  return response.json();
}

export async function deleteEmployment(employmentId: string): Promise<void> {
  const response = await fetch(`${apiUrl}/api/employment/${employmentId}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete this employment record.");
}

export async function fetchEducation(personId: string): Promise<Education[]> {
  const response = await fetch(`${apiUrl}/api/people/${personId}/education`);
  if (!response.ok) throw new Error("Could not load education history.");
  return response.json();
}

export type EducationPayload = {
  degree_type: DegreeType;
  school: string;
  graduation_year?: number | null;
};

export async function createEducation(personId: string, payload: EducationPayload): Promise<Education> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/people/${personId}/education`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not add this education record."));
  }
  return response.json();
}

/** Every field is optional and only sent when present: an omitted key leaves it unchanged. */
export type EducationEditPayload = {
  school?: string | null;
  graduation_year?: number | null;
};

export async function updateEducation(educationId: string, payload: EducationEditPayload): Promise<Education> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/education/${educationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not save this education record."));
  }
  return response.json();
}

export async function deleteEducation(educationId: string): Promise<void> {
  const response = await fetch(`${apiUrl}/api/education/${educationId}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete this education record.");
}

export async function fetchTeamMembers(): Promise<TeamMember[]> {
  const response = await fetch(`${apiUrl}/api/team-members`);
  if (!response.ok) throw new Error("Could not load the team.");
  return response.json();
}

export type InteractionPayload = {
  interaction_type: InteractionType;
  summary?: string | null;
  /** ISO datetime. Defaults to now if omitted. */
  occurred_at?: string | null;
  organization_ids?: string[];
};

/** Who logged an activity is never part of its payload: the API takes it from the Team Member the
 * browser is acting as, sent in this header. */
function actingHeaders(actingTeamMemberId: string): Record<string, string> {
  return { "Content-Type": "application/json", "X-Acting-Team-Member": actingTeamMemberId };
}

async function postInteraction(path: string, body: unknown, actingTeamMemberId: string): Promise<Interaction> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, { method: "POST", headers: actingHeaders(actingTeamMemberId), body: JSON.stringify(body) });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not log the interaction."));
  }
  return response.json();
}

export function createInteraction(personId: string, payload: InteractionPayload, actingTeamMemberId: string): Promise<Interaction> {
  return postInteraction(`/api/people/${personId}/interactions`, payload, actingTeamMemberId);
}

/** Logs an activity from an organization's page. The organization is always part of it; the person
 * is optional, and when given the same single record is part of their activity too. */
export function createOrganizationInteraction(
  organizationId: string,
  payload: InteractionPayload & { person_id: string | null },
  actingTeamMemberId: string,
): Promise<Interaction> {
  return postInteraction(`/api/organizations/${organizationId}/interactions`, payload, actingTeamMemberId);
}

/** Every field is optional and only applied when present, matching `InteractionUpdate` in the
 * backend schemas: an omitted key leaves it unchanged, `null` clears a nullable field. */
export type InteractionEditPayload = {
  interaction_type?: InteractionType;
  summary?: string | null;
  occurred_at?: string | null;
  /** Replaces the full set of linked organizations when present. */
  organization_ids?: string[];
};

export async function updateInteraction(interactionId: string, payload: InteractionEditPayload): Promise<Interaction> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/interactions/${interactionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Could not save the interaction."));
  }
  return response.json();
}

export async function deleteInteraction(interactionId: string): Promise<void> {
  const response = await fetch(`${apiUrl}/api/interactions/${interactionId}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete the interaction.");
}
