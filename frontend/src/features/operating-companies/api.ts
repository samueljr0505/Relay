import { OrganizationRecord } from "@/features/organizations/api";

import { CompanyOpportunity, OperatingCompanyRecord, OperatorPeriod } from "./types";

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
