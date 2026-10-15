import { OrganizationRecord } from "@/features/organizations/api";

import { CompanyOpportunity, OperatingCompanyRecord, OperatorPeriod, TimelineEvent } from "./types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function fetchOperatingCompanies(signal?: AbortSignal): Promise<OperatingCompanyRecord[]> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/operating-companies`, { signal });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error("Could not load operating companies.");
  return response.json();
}

/** All-or-nothing: throws with the server's reason (and deletes nothing) if any company is still
 * referenced by people, investments, roles or ownership. */
export async function bulkDeleteOperatingCompanies(organizationIds: string[]): Promise<number> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/operating-companies/bulk`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organization_ids: organizationIds }),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Could not delete operating companies.");
  }
  const result: { deleted_count: number } = await response.json();
  return result.deleted_count;
}

async function getJson<T>(path: string, fallback: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, { signal });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(fallback);
  return response.json();
}

/** Everyone who has operated the company, current first; one row per stretch as an operator. */
export function fetchOperatorHistory(organizationId: string, signal?: AbortSignal): Promise<OperatorPeriod[]> {
  return getJson(`/api/operating-companies/${organizationId}/operators`, "Could not load operator history.", signal);
}

/** Search funds tracking the company as an acquisition target. */
export function fetchCompanyOpportunities(organizationId: string, signal?: AbortSignal): Promise<CompanyOpportunity[]> {
  return getJson(`/api/operating-companies/${organizationId}/opportunities`, "Could not load pipeline interest.", signal);
}

/** The controlled Sector list. */
export function fetchSectors(signal?: AbortSignal): Promise<string[]> {
  return getJson("/api/operating-companies/sectors", "Could not load sectors.", signal);
}

export type OperatingCompanyCreatePayload = {
  name: string;
  sector?: string | null;
  industry_detail?: string | null;
  website?: string | null;
  headquarters_city?: string | null;
  headquarters_state_region?: string | null;
  headquarters_country?: string | null;
  status?: string;
  /** When set, the acquisition is recorded in the same transaction as the company is created. */
  search_fund_id?: string | null;
  /** Close date if known; empty stays unknown. */
  acquired_on?: string | null;
  actor_id?: string | null;
};

/** Creates the company — and, when a fund is named, records the acquisition — atomically. */
export async function createOperatingCompany(payload: OperatingCompanyCreatePayload): Promise<OrganizationRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/operating-companies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : Array.isArray(detail) && typeof detail[0]?.msg === "string" ? detail[0].msg : "Could not add this company.");
  }
  return response.json();
}

async function sendEvent(path: string, init: RequestInit, fallback: string): Promise<OrganizationRecord> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, init);
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : fallback);
  }
  return response.json();
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/** Records or corrects the date the company was acquired; carries through to the fund and operators. */
export function updateAcquisitionDate(organizationId: string, acquiredOn: string, actorId: string | null): Promise<OrganizationRecord> {
  return sendEvent(
    `/api/operating-companies/${organizationId}/acquisition`,
    { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ acquired_on: acquiredOn, actor_id: actorId }) },
    "Could not save the acquisition date.",
  );
}

/** Records or corrects the date an exited company exited; carries through to the operators and
 * board seats that ended with it. */
export function updateExitDate(organizationId: string, exitedOn: string): Promise<OrganizationRecord> {
  return sendEvent(
    `/api/operating-companies/${organizationId}/exit`,
    { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ exited_on: exitedOn }) },
    "Could not save the exit date.",
  );
}

/** Undoes a mistaken acquisition: searchers it promoted go back to searching and the fund is unlinked.
 * The fund's ownership stake is kept unless `removeOwnership` is set. */
export function undoAcquisition(organizationId: string, actorId: string | null, removeOwnership = false): Promise<OrganizationRecord> {
  const params = new URLSearchParams();
  if (actorId) params.set("actor_id", actorId);
  if (removeOwnership) params.set("remove_ownership", "true");
  const query = params.size ? `?${params}` : "";
  return sendEvent(`/api/operating-companies/${organizationId}/acquisition${query}`, { method: "DELETE" }, "Could not undo this acquisition.");
}

export type ExitPayload = {
  /** Empty when the exit date isn't known. */
  exited_on: string | null;
  end_operators: boolean;
  end_board_seats: boolean;
  actor_id: string | null;
};

/** Marks the company Exited, optionally ending its operators and board seats in the same step. */
export function exitOperatingCompany(organizationId: string, payload: ExitPayload): Promise<OrganizationRecord> {
  return sendEvent(
    `/api/operating-companies/${organizationId}/exit`,
    { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(payload) },
    "Could not mark this company as exited.",
  );
}

/** Puts an exited company back to Active; `restoreRoles` also reverses the operators and board seats its exit ended. */
export function reactivateOperatingCompany(organizationId: string, restoreRoles: boolean, actorId: string | null): Promise<OrganizationRecord> {
  return sendEvent(
    `/api/operating-companies/${organizationId}/reactivate`,
    { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ restore_roles: restoreRoles, actor_id: actorId }) },
    "Could not reactivate this company.",
  );
}

/** Everything that happened to the company, newest first, with undated events last. */
export function fetchCompanyTimeline(organizationId: string, signal?: AbortSignal): Promise<TimelineEvent[]> {
  return getJson(`/api/operating-companies/${organizationId}/timeline`, "Could not load the timeline.", signal);
}

async function sendJson<T>(path: string, method: string, body: unknown, fallback: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, { method, headers: JSON_HEADERS, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : fallback);
  }
  return response.json();
}

/** Makes an existing person an operator of the company. This only records the operator
 * relationship; a searcher whose fund hasn't acquired the company is refused unless the caller
 * explicitly sets `record_acquisition`, which records the fund's acquisition as well. */
export function addOperator(
  organizationId: string,
  payload: { person_id: string; started_on: string | null; record_acquisition: boolean; actor_id: string | null },
): Promise<OperatorPeriod[]> {
  return sendJson(`/api/operating-companies/${organizationId}/operators`, "POST", payload, "Could not add this operator.");
}

/** Corrects when someone started and/or stopped operating the company. Only the keys sent change;
 * null marks a date unknown. Returns the refreshed operator history. */
export function updateOperatorDates(
  organizationId: string,
  periodId: string,
  dates: { started_on?: string | null; ended_on?: string | null },
): Promise<OperatorPeriod[]> {
  return sendJson(`/api/operating-companies/${organizationId}/operator-periods/${periodId}`, "PATCH", dates, "Could not save these dates.");
}

/** Marks several companies Exited with one date — all of them, or none. Returns how many. */
export async function bulkExitOperatingCompanies(organizationIds: string[], payload: ExitPayload): Promise<number> {
  const result = await sendJson<{ updated_count: number }>(
    "/api/operating-companies/bulk-exit",
    "POST",
    { organization_ids: organizationIds, ...payload },
    "Could not mark these companies as exited.",
  );
  return result.updated_count;
}

/** Puts several exited companies back to Active — all of them, or none. Returns how many. */
export async function bulkReactivateOperatingCompanies(organizationIds: string[], restoreRoles: boolean, actorId: string | null): Promise<number> {
  const result = await sendJson<{ updated_count: number }>(
    "/api/operating-companies/bulk-reactivate",
    "POST",
    { organization_ids: organizationIds, restore_roles: restoreRoles, actor_id: actorId },
    "Could not reactivate these companies.",
  );
  return result.updated_count;
}

/** Sets (or, with null, clears) the sector on several companies — all of them, or none. */
export async function bulkSetSector(organizationIds: string[], sector: string | null): Promise<number> {
  const result = await sendJson<{ updated_count: number }>(
    "/api/operating-companies/bulk",
    "PATCH",
    { organization_ids: organizationIds, sector },
    "Could not set the sector.",
  );
  return result.updated_count;
}
