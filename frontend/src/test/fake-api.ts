import { vi } from "vitest";

import { OperatingCompanyRecord } from "@/features/operating-companies/types";
import { OrganizationRecord } from "@/features/organizations/api";
import { LifecycleStage, PersonRecord } from "@/features/people/types";
import { SearchFundRecord } from "@/features/search-funds/types";

const slug = (name: string) => name.toLowerCase().replace(/\s+/g, "-");

export function company(name: string, overrides: Partial<OperatingCompanyRecord> = {}): OperatingCompanyRecord {
  return {
    organization_id: `id-${slug(name)}`,
    name,
    industry: null,
    industry_detail: null,
    website: null,
    headquarters_display: null,
    status: "active",
    parent_organization_id: null,
    parent_organization_name: null,
    acquired_on: null,
    exited_on: null,
    operators: [],
    investor_count: 0,
    investors: [],
    backed_by_home_firm: false,
    board_member_count: 0,
    board_members: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

/** A prospect named "<first> Chen" unless overridden, with one open period in its stage. */
export function person(first: string, overrides: Partial<PersonRecord> = {}): PersonRecord {
  const stage: LifecycleStage = overrides.lifecycle_stage ?? "prospect";
  return {
    id: `id-${slug(first)}`,
    first_name: first,
    last_name: "Chen",
    email: null,
    phone: null,
    linkedin_url: null,
    mba_school: null,
    undergrad_school: null,
    graduation_year: null,
    country: null,
    lifecycle_stage: stage,
    prospect_score: null,
    lead_source: null,
    leads: null,
    backed_by_home_firm: false,
    last_contact_at: null,
    created_at: "2026-01-01T00:00:00Z",
    roles: [],
    lifecycle: [{ id: `period-${slug(first)}-1`, sequence: 1, stage, organization_id: null, organization_name: null, organization_industry: null, prospect_score: null, started_on: "2026-01-01", ended_on: null, is_current: true, note: null, created_at: "2026-01-01T00:00:00Z", created_by_name: null }],
    ...overrides,
  };
}

export function fund(name: string, overrides: Partial<SearchFundRecord> = {}): SearchFundRecord {
  return {
    organization_id: `id-${slug(name)}`,
    name,
    website: null,
    headquarters: null,
    headquarters_city: null,
    headquarters_state_region: null,
    headquarters_country: null,
    headquarters_display: null,
    status: "active",
    search_type: null,
    phase: "searching",
    search_start_date: null,
    search_end_date: null,
    target_industries: null,
    target_geographies: null,
    target_revenue_min: null,
    target_revenue_max: null,
    target_ebitda_min: null,
    target_ebitda_max: null,
    gap_search_fund: false,
    commitment_status: null,
    portfolio_companies: [],
    searchers: [],
    investors: [],
    investor_count: 0,
    known_investment_amount: null,
    backed_by_home_firm: false,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

export type Call = { method: string; path: string; body: unknown };

type Records = {
  companies?: OperatingCompanyRecord[];
  people?: PersonRecord[];
  funds?: SearchFundRecord[];
  teamMembers?: string[];
  /** Search funds and operating companies a stage change can pick (what `/api/organizations` lists). */
  organizations?: Pick<OrganizationRecord, "id" | "name" | "organization_type">[];
  /** People that exist but are not on the listed page, so only opening them by id finds them. */
  unlistedPeople?: PersonRecord[];
};

/** When set, that table's bulk delete answers 409 with this reason. */
type Refusals = { companies?: string; people?: string; funds?: string; addLeads?: string; savePerson?: string };

/**
 * A tiny in-memory stand-in for the API, installed as the global `fetch`. It lists the three
 * tables and applies their bulk actions; every write is recorded in `calls` for assertions.
 */
export function fakeApi(records: Records, refusals: Refusals = {}) {
  let companies = records.companies ?? [];
  let people = records.people ?? [];
  let funds = records.funds ?? [];
  const teamMembers = (records.teamMembers ?? []).map((name) => ({ id: `tm-${slug(name)}`, name, email: null, is_active: true }));
  const calls: Call[] = [];
  /** The query string of every people list request, e.g. "?page=1&missing_dates=true". */
  const peopleListQueries: string[] = [];
  const findPerson = (id: string) => [...people, ...(records.unlistedPeople ?? [])].find((item) => item.id === id);
  const changePerson = (id: string, changes: Partial<PersonRecord>) => {
    people = people.map((item) => (item.id === id ? { ...item, ...changes } : item));
    return people.find((item) => item.id === id)!;
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    // Requests go to this app's own /api routes, so the paths are relative.
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method !== "GET") calls.push({ method, path: url.pathname, body });

    if (method === "GET") {
      if (url.pathname === "/api/team-members") return json(teamMembers);
      if (url.pathname === "/api/people") peopleListQueries.push(url.search);
      if (url.pathname === "/api/people") return json({ items: people, total: people.length, lifecycle_counts: {}, page: 1, page_size: 25, has_next: false });
      if (url.pathname === "/api/search-funds") return json(funds);
      if (url.pathname === "/api/operating-companies") return json(companies);
      if (url.pathname === "/api/organizations") return json((records.organizations ?? []).filter((item) => item.organization_type === url.searchParams.get("organization_type")));
      const personPath = url.pathname.match(/^\/api\/people\/([^/]+)(\/.*)?$/);
      if (personPath) {
        const found = findPerson(personPath[1]);
        if (!found) return json({ detail: "Person not found" }, 404);
        return personPath[2] ? json([]) : json(found);
      }
    }

    const personPath = url.pathname.match(/^\/api\/people\/([^/]+)(\/.*)?$/);
    if (method === "POST" && url.pathname === "/api/people") {
      if (refusals.savePerson) return json({ detail: refusals.savePerson }, 409);
      const created = person(body.first_name, {
        last_name: body.last_name,
        email: body.email,
        country: body.country,
        leads: body.leads,
        lifecycle_stage: body.lifecycle.stage,
        prospect_score: body.lifecycle.prospect_score ?? null,
      });
      people = [created, ...people];
      return json(created, 201);
    }
    if (method === "PATCH" && personPath && !personPath[2] && personPath[1] !== "bulk") {
      if (refusals.savePerson) return json({ detail: refusals.savePerson }, 409);
      return json(changePerson(personPath[1], body));
    }
    if (method === "POST" && personPath?.[2] === "/lifecycle/transitions") {
      const current = findPerson(personPath[1])!;
      const target = (records.organizations ?? []).find((item) => item.id === body.organization_id);
      const lifecycle = [
        ...current.lifecycle.map((period) => (period.is_current ? { ...period, is_current: false, ended_on: body.effective_on } : period)),
        { ...current.lifecycle[0], id: `period-${personPath[1]}-${current.lifecycle.length + 1}`, sequence: current.lifecycle.length + 1, stage: body.stage as LifecycleStage, organization_id: body.organization_id, organization_name: target?.name ?? null, started_on: body.effective_on, ended_on: null, is_current: true, note: body.note },
      ];
      return json(changePerson(personPath[1], { lifecycle_stage: body.stage, lifecycle }));
    }

    const companyIds: string[] = body?.organization_ids ?? [];
    const updateCompanies = (changes: Partial<OperatingCompanyRecord>) => {
      companies = companies.map((item) => (companyIds.includes(item.organization_id) ? { ...item, ...changes } : item));
      return json({ updated_count: companyIds.length });
    };
    if (url.pathname === "/api/operating-companies/bulk-exit") return updateCompanies({ status: "exited", exited_on: body.exited_on });
    if (url.pathname === "/api/operating-companies/bulk-reactivate") return updateCompanies({ status: "active", exited_on: null });

    if (method === "DELETE" && url.pathname === "/api/operating-companies/bulk") {
      if (refusals.companies) return json({ detail: refusals.companies }, 409);
      companies = companies.filter((item) => !companyIds.includes(item.organization_id));
      return json({ deleted_count: companyIds.length });
    }
    if (method === "DELETE" && url.pathname === "/api/search-funds/bulk") {
      if (refusals.funds) return json({ detail: refusals.funds }, 409);
      funds = funds.filter((item) => !companyIds.includes(item.organization_id));
      return json({ deleted_count: companyIds.length });
    }
    if (method === "DELETE" && url.pathname === "/api/people/bulk") {
      if (refusals.people) return json({ detail: refusals.people }, 409);
      const ids: string[] = body.person_ids;
      people = people.filter((item) => !ids.includes(item.id));
      return json({ deleted_count: ids.length });
    }
    if (method === "PATCH" && url.pathname === "/api/people/bulk/lead-source") {
      const ids: string[] = body.person_ids;
      people = people.map((item) => (ids.includes(item.id) ? { ...item, lead_source: body.lead_source } : item));
      return json({ updated_count: ids.length });
    }
    if (method === "PATCH" && url.pathname === "/api/people/bulk") {
      if (refusals.addLeads) return json({ detail: refusals.addLeads }, 422);
      const ids: string[] = body.person_ids;
      people = people.map((item) => (ids.includes(item.id) ? { ...item, leads: [...new Set([...(item.leads ?? []), ...body.add_leads])].sort() } : item));
      return json({ updated_count: ids.length });
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}`);
  };

  vi.stubGlobal("fetch", vi.fn(handler));
  return { calls, peopleListQueries };
}
