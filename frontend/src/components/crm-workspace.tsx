"use client";

import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";

import AddPersonModal from "@/components/add-person-modal";
import EditOperatingCompanyModal from "@/components/edit-operating-company-modal";
import EditPersonModal from "@/components/edit-person-modal";
import OperatingCompanyDetail from "@/components/operating-company-detail";
import PersonDetail from "@/components/person-detail";
import Dropdown from "@/components/dropdown";
import LifecycleModal from "@/components/lifecycle-modal";
import SearchFundModal from "@/components/search-fund-modal";
import SearchFundDetail from "@/components/search-fund-detail";
import { showToast, ToastHost } from "@/components/toast";
import { useOperatingCompanies } from "@/features/operating-companies/use-operating-companies";
import { OperatingCompanyRecord } from "@/features/operating-companies/types";
import { createOrganization, fetchOrganization, OrganizationRecord, updateOrganization } from "@/features/organizations/api";
import { PEOPLE_PAGE_SIZE, PEOPLE_PAGE_SIZE_OPTIONS, usePeople } from "@/features/people/use-people";
import { fetchPerson, fetchTeamMembers, PeopleSort } from "@/features/people/api";
import { LIFECYCLE_STAGES } from "@/features/people/lifecycle";
import { LifecyclePeriod, PersonRecord, TeamMember } from "@/features/people/types";
import { useSearchFunds } from "@/features/search-funds/use-search-funds";
import { COMMITMENT_STATUS_LABELS, FUND_PHASE_LABEL, fundStatus, FundStatus, FUND_STATUS_TONE, SEARCH_TYPE_LABELS, SearchFundRecord } from "@/features/search-funds/types";
import { useActingTeamMember, usePeopleColumnPreference, useSearchFundColumnPreference } from "@/features/people/view-preferences";

type View = "people" | "funds" | "companies";
type MenuName = "filter";
type IconName = "bell" | "building" | "chevronDown" | "chevronRight" | "clock" | "filter" | "grid" | "home" | "layout" | "link" | "plus" | "search" | "users" | "activity";

type Row = { id?: string; name: string; values: string[]; color: string; initials?: string; stage?: string; enduranceBacked?: boolean; searchText?: string };
type FormField = { key: string; label: string; placeholder: string; type?: "text" | "url" | "number" | "select"; options?: string[] };
type PageConfig = { title: string; count: string; description: string; tabs: string[]; columns: string[]; placeholder: string; action: string; fields: FormField[] };

const configs: Record<View, PageConfig> = {
  people: { title: "People", count: "0", description: "Searchers, operators, prospects, and ETA ecosystem talent", tabs: ["All", "Prospects", "Searchers", "Operators", "Exited Operators"], columns: ["Name", "Email", "LinkedIn", "ETA Stage", "Country", "Endurance Lead", "Last Contact", "Prospect Score", "Lead Source", "Search Fund", "Fund Stage", "Launch Date", "Operating Co", "Sector", "Acquisition Date"], placeholder: "Search by name, MBA school, search fund, firm...", action: "Add Person", fields: [] },
  funds: { title: "Search Funds", count: "0", description: "Traditional, self-funded, accelerator & alternative search vehicles across North America & Europe", tabs: ["All", "Searching", "Acquired", "Concluded", "GAP Search Funds", "Endurance Invested"], columns: ["Search fund name", "Searcher(s)", "Status", "Search fund type", "Launch date", "GAP search fund", "Partnered search", "Commitment status", "Investors", "Operating Companies"], placeholder: "Search search fund name, searchers, location, investors...", action: "Add Search Fund", fields: [] },
  companies: { title: "Operating Companies", count: "0", description: "Portfolio & target companies acquired via Entrepreneurship Through Acquisition (ETA).", tabs: ["All", "Active", "Endurance Backed"], columns: ["Company name", "Search fund", "Operator(s)", "Investors", "Board members", "Sector"], placeholder: "Search operating companies, sectors, operators...", action: "Add Company", fields: [{ key: "name", label: "Company name", placeholder: "e.g. ABC Fire & Safety Inc." }, { key: "sector", label: "Sector", placeholder: "e.g. Building Services" }] },
};

const rows: Record<View, Row[]> = {
  people: [],
  funds: [],
  companies: [],
};

/** One predicate per Operating Companies tab, in the same order as `configs.companies.tabs`. */
const COMPANY_TAB_FILTERS: ((row: Row) => boolean)[] = [
  () => true,
  (row) => row.stage === "active",
  (row) => Boolean(row.enduranceBacked),
];

/** Columns backed by a plain, directly-sortable Person field. Roles/LinkedIn/Search Fund/Operating Co
 * are derived from related tables and aren't included since the API has no simple column to sort by. */
const PEOPLE_SORTABLE_COLUMNS: Record<string, string> = {
  Name: "name",
  Email: "email",
  "ETA Stage": "lifecycle_stage",
  Country: "country",
  "Last Contact": "last_contact_at",
  "Prospect Score": "prospect_score",
};
/** Which columns each People tab prioritizes, in the same order as `configs.people.tabs` maps to
 * `lifecycleStage` values ("" = All). A column not listed here for the active tab stays hidden
 * regardless of the user's column preference — the same technique Prospect Score already used. */
const PEOPLE_TAB_COLUMNS: Record<string, string[]> = {
  "": ["Name", "Email", "LinkedIn", "ETA Stage", "Country", "Endurance Lead", "Last Contact", "Search Fund", "Operating Co"],
  prospect: ["Name", "Email", "Country", "Prospect Score", "Lead Source", "Endurance Lead", "Last Contact"],
  searcher: ["Name", "Email", "Search Fund", "Fund Stage", "Launch Date", "Country", "Endurance Lead", "Last Contact"],
  operator: ["Name", "Operating Co", "Search Fund", "Sector", "Acquisition Date", "Endurance Lead", "Last Contact"],
  exited_operator: ["Name", "Operating Co", "Search Fund", "Sector", "Acquisition Date", "Endurance Lead", "Last Contact"],
};
/** One predicate per Search Funds tab, in the same order as `configs.funds.tabs`. */
const FUND_TAB_FILTERS: ((row: Row) => boolean)[] = [
  () => true,
  (row) => row.values[1] === "Searching",
  (row) => row.values[1] === "Acquired",
  (row) => row.values[1] === "Concluded",
  (row) => row.values[4] === "Yes",
  (row) => row.enduranceBacked === true,
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Search fund rows only carry a "Mon YYYY" launch date string; turn it into a sortable timestamp. */
function fundLaunchDate(row: Row): number {
  const [month, year] = row.values[3]?.split(" ") ?? [];
  const monthIndex = MONTHS.indexOf(month);
  return monthIndex === -1 ? 0 : new Date(Number(year), monthIndex).getTime();
}
/** Text shown for `column` on a search fund row, so any column can be sorted generically. */
function fundColumnValue(row: Row, column: string): string {
  const index = configs.funds.columns.indexOf(column);
  return index <= 0 ? row.name : row.values[index - 1] ?? "";
}
/** "—" sorts lowest; otherwise the plain count shown in the cell. */
function fundCountValue(row: Row, column: string): number {
  const value = fundColumnValue(row, column);
  return value === "—" ? -1 : Number(value);
}
const FUND_COUNT_COLUMNS = new Set(["Investors", "Operating Companies"]);
function compareFundRows(a: Row, b: Row, column: string, direction: "asc" | "desc"): number {
  const result =
    column === "Launch date" ? fundLaunchDate(a) - fundLaunchDate(b)
    : FUND_COUNT_COLUMNS.has(column) ? fundCountValue(a, column) - fundCountValue(b, column)
    : fundColumnValue(a, column).localeCompare(fundColumnValue(b, column));
  return direction === "asc" ? result : -result;
}
/** Stable hook for per-column CSS, so hiding a column cannot shift styling onto its neighbour. */
const columnSlug = (column: string) => column.toLowerCase().replace(/[^a-z0-9]+/g, "-");
/** The primary column identifies the row, so it stays visible and cannot be toggled off. Same position (0) in both the people and search fund column lists. */
const PINNED_COLUMN_INDEX = 0;
/** ETA Lifecycle Stage cells only carry the display text ("exited operator"), so map it back to a pill tone. */
function stageTone(display: string): string {
  if (display.startsWith("exited")) return "exited";
  if (display === "searcher" || display === "operator" || display === "investor") return display;
  return "prospect";
}
const titleCase = (value: string) => value.replace(/\b\w/g, (letter) => letter.toUpperCase());
/** The person's most recent period in any of `stages`, e.g. their current (or most recent) searcher period. */
function latestPeriod(person: PersonRecord, stages: string[]): LifecyclePeriod | undefined {
  return person.lifecycle.findLast((period) => stages.includes(period.stage));
}
/** Compact "Mon D, YYYY" for a table cell; reuses `MONTHS` already defined for fund launch dates. */
function shortDateLabel(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}
/** Column order must match `configs.people.columns.slice(1)` (Name is pinned separately). */
function personRow(person: PersonRecord, searchFundsByOrgId: Map<string, SearchFundRecord>): Row {
  const searcherPeriod = latestPeriod(person, ["searcher"]);
  const operatorPeriod = latestPeriod(person, ["operator", "exited_operator"]);
  const fund = searcherPeriod?.organization_id ? searchFundsByOrgId.get(searcherPeriod.organization_id) : undefined;
  return {
    id: person.id,
    name: `${person.first_name} ${person.last_name}`,
    values: [
      person.email ?? "—",
      person.linkedin_url ? "Profile" : "—",
      person.lifecycle_stage ? LIFECYCLE_STAGES[person.lifecycle_stage].label.toLowerCase() : "—",
      person.country ?? "—",
      person.endurance_leads?.length ? person.endurance_leads.join(", ") : "—",
      shortDateLabel(person.last_contact_at),
      person.prospect_score === null ? "—" : `${person.prospect_score} / 5`,
      person.lead_source ?? "—",
      searcherPeriod?.organization_name ?? "—",
      fund ? FUND_PHASE_LABEL[fund.phase] : "—",
      fund?.search_start_date ? shortDateLabel(fund.search_start_date) : "—",
      operatorPeriod?.organization_name ?? "—",
      operatorPeriod?.organization_industry ?? "—",
      shortDateLabel(operatorPeriod?.started_on ?? null),
    ],
    color: "#8ba7a2",
  };
}

function fundLaunchLabel(date: string | null): string {
  if (!date) return "—";
  const [year, month] = date.split("-");
  return `${MONTHS[Number(month) - 1] ?? ""} ${year}`.trim();
}

/** Column order: Searcher(s), Status, Type, Launch date, GAP, Partnered search, Commitment status, Investors, Operating Companies. */
function fundRow(fund: SearchFundRecord, index: number): Row {
  const searcherCount = fund.searchers.length;
  return {
    id: fund.organization_id,
    name: fund.name,
    enduranceBacked: fund.endurance_backed,
    // Investor and portfolio-company names are searchable (see filteredRows) without being shown
    // in the table — both columns only ever show a count (see values below).
    searchText: [...fund.investors, ...fund.portfolio_companies.map((company) => company.name)].join(" "),
    values: [
      searcherCount ? fund.searchers.map((searcher) => searcher.name).join(" & ") : "—",
      fundStatus(fund.phase),
      fund.search_type ? SEARCH_TYPE_LABELS[fund.search_type] : "—",
      fundLaunchLabel(fund.search_start_date),
      fund.gap_search_fund ? "Yes" : "No",
      // Partnered means two searchers on one search, so it is derived rather than stored.
      searcherCount > 1 ? "Yes" : searcherCount === 1 ? "No" : "—",
      fund.commitment_status ? COMMITMENT_STATUS_LABELS[fund.commitment_status] : "—",
      fund.investor_count > 0 ? String(fund.investor_count) : "—",
      fund.portfolio_companies.length > 0 ? String(fund.portfolio_companies.length) : "—",
    ],
    color: index % 2 === 0 ? "#e1dcff" : "#dbeaff",
  };
}

/** Column order: Search fund, Operator(s), Investors, Board members, Sector. */
function companyRow(company: OperatingCompanyRecord, index: number): Row {
  return {
    id: company.organization_id,
    name: company.name,
    enduranceBacked: company.endurance_backed,
    stage: company.status,
    values: [
      company.parent_organization_name ?? "—",
      company.operators.length ? company.operators.map((operator) => operator.name).join(" & ") : "—",
      company.investor_count > 0 ? String(company.investor_count) : "—",
      company.board_member_count > 0 ? String(company.board_member_count) : "—",
      company.industry ?? "—",
    ],
    color: index % 2 === 0 ? "#e1dcff" : "#dbeaff",
  };
}

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>, building: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2" /></>, chevronDown: <path d="m6 9 6 6 6-6" />, chevronRight: <path d="m9 18 6-6-6-6" />, clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>, filter: <path d="M4 5h16M7 12h10m-7 7h4" />, grid: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>, home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></>, layout: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M9 10h12" /></>, link: <><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.1 1.1" /><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.1-1.1" /></>, plus: <><path d="M12 5v14M5 12h14" /></>, search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4 4" /></>, users: <><path d="M16 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-3A4.5 4.5 0 0 0 4 18.5V20" /><circle cx="10" cy="7" r="3" /><path d="M16 4.5a3 3 0 0 1 0 5.8" /></>, activity: <><path d="M3 12h4l2-7 4 14 2-7h6" /></>,
  };
  return <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function CrmWorkspace() {
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [actingTeamMemberId, setActingTeamMemberId] = useActingTeamMember();
  const [actingMenuOpen, setActingMenuOpen] = useState(false);
  useEffect(() => {
    fetchTeamMembers().then(setTeamMembers).catch(() => undefined);
  }, []);
  const actingTeamMember = teamMembers.find((member) => member.id === actingTeamMemberId) ?? null;

  const [view, setView] = useState<View>("people");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [editPersonId, setEditPersonId] = useState<string | null>(null);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [openPersonFallback, setOpenPersonFallback] = useState<PersonRecord | null>(null);
  const [openFundId, setOpenFundId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [lifecycleStage, setLifecycleStage] = useState("");
  const [fundsTabIndex, setFundsTabIndex] = useState(0);
  const [fundsSortColumn, setFundsSortColumn] = useState("Launch date");
  const [fundsSortDirection, setFundsSortDirection] = useState<"asc" | "desc">("desc");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<{ kind: "people" | "funds" | "companies"; ids: string[]; message: string } | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [fundsPageRaw, setFundsPage] = useState(1);
  const [fundsPageSize, setFundsPageSize] = useState<number>(PEOPLE_PAGE_SIZE);
  const [selectedFundIds, setSelectedFundIds] = useState<string[]>([]);
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [stagePersonId, setStagePersonId] = useState<string | null>(null);
  const [fundModal, setFundModal] = useState<{ fund?: SearchFundRecord } | null>(null);
  const [peopleSort, setPeopleSort] = useState<PeopleSort>("newest");
  const [peoplePageSize, setPeoplePageSize] = useState<number>(PEOPLE_PAGE_SIZE);
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [visiblePeopleColumns, setVisiblePeopleColumns] = usePeopleColumnPreference(configs.people.columns);
  const [visibleFundColumns, setVisibleFundColumns] = useSearchFundColumnPreference(configs.funds.columns);
  const config = configs[view];
  const { items: peopleRecords, total: peopleTotal, lifecycle_counts: lifecycleCounts, page: peoplePage, has_next: peopleHasNext, setPage: setPeoplePage, add: addPerson, remove: removePeople, replace: replacePerson, applyStageChange, error: peopleError } = usePeople(query, lifecycleStage, peopleSort, peoplePageSize);
  const { items: fundRecords, error: fundsError, save: saveSearchFund, remove: removeSearchFunds, refresh: refreshSearchFunds } = useSearchFunds();
  const fundRows = useMemo(() => fundRecords.map(fundRow), [fundRecords]);
  const { items: companyRecords, error: companiesError, remove: removeCompanies, refresh: refreshCompanies } = useOperatingCompanies();
  const companyRows = useMemo(() => companyRecords.map(companyRow), [companyRecords]);
  const [openCompanyId, setOpenCompanyId] = useState<string | null>(null);
  const [editingCompanyOrg, setEditingCompanyOrg] = useState<OrganizationRecord | null>(null);
  const openCompany = view === "companies" && openCompanyId ? companyRecords.find((company) => company.organization_id === openCompanyId) : undefined;
  const searchFundsByOrgId = useMemo(() => new Map(fundRecords.map((fund) => [fund.organization_id, fund])), [fundRecords]);
  const peopleRows: Row[] = peopleRecords?.map((person) => personRow(person, searchFundsByOrgId)) ?? rows.people;
  const stagePerson = stagePersonId ? peopleRecords.find((person) => person.id === stagePersonId) : undefined;
  const editPerson = editPersonId ? peopleRecords.find((person) => person.id === editPersonId) : undefined;
  const openPerson = view === "people" && openPersonId
    ? peopleRecords?.find((person) => person.id === openPersonId) ?? (openPersonFallback?.id === openPersonId ? openPersonFallback : undefined)
    : undefined;
  const openFund = view === "funds" && openFundId ? fundRecords.find((fund) => fund.organization_id === openFundId) : undefined;

  // Restore a deep link (?person=<id> or ?fund=<id>) on first load, e.g. from a copied link. This
  // has to run after mount (the URL isn't known during server rendering), so it syncs from
  // `window` once rather than computing state during render.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const personId = params.get("person");
    const fundId = params.get("fund");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the initial browser URL, not a derived-state loop
    if (personId) setOpenPersonId(personId);
    if (fundId) { setOpenFundId(fundId); setView("funds"); }
  }, []);

  // The open person may not be on the currently loaded page of results (always true for a fresh
  // deep link, since the list starts empty): fetch it directly so the detail page still resolves.
  useEffect(() => {
    if (!openPersonId || peopleRecords?.some((person) => person.id === openPersonId)) return;
    if (openPersonFallback?.id === openPersonId) return;
    let cancelled = false;
    fetchPerson(openPersonId)
      .then((person) => { if (!cancelled) setOpenPersonFallback(person); })
      .catch(() => { if (!cancelled) setOpenPersonId(null); });
    return () => { cancelled = true; };
  }, [openPersonId, peopleRecords, openPersonFallback]);

  // Keep the URL in sync so the address bar (and a "Copy Link") always points back to what's open.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (openPersonId) params.set("person", openPersonId);
    else params.delete("person");
    if (openFundId) params.set("fund", openFundId);
    else params.delete("fund");
    const query = params.toString();
    window.history.replaceState(null, "", query ? `${window.location.pathname}?${query}` : window.location.pathname);
  }, [openPersonId, openFundId]);
  const filteredRows = useMemo(() => {
    const matched = (view === "people" ? peopleRows : view === "funds" ? fundRows : view === "companies" ? companyRows : rows[view]).filter((row) => {
      if (view === "people") return true;
      if (view === "funds" && !FUND_TAB_FILTERS[fundsTabIndex](row)) return false;
      if (view === "companies" && !COMPANY_TAB_FILTERS[fundsTabIndex](row)) return false;
      return `${row.name} ${row.values.join(" ")} ${row.searchText ?? ""}`.toLowerCase().includes(query.toLowerCase());
    });
    if (view !== "funds") return matched;
    return [...matched].sort((a, b) => compareFundRows(a, b, fundsSortColumn, fundsSortDirection));
  }, [peopleRows, fundRows, companyRows, query, view, fundsTabIndex, fundsSortColumn, fundsSortDirection]);
  const navigation = [{ view: "people" as const, label: "People", icon: "users" as const }, { view: "funds" as const, label: "Search Funds", icon: "clock" as const }, { view: "companies" as const, label: "Operating Companies", icon: "building" as const }];
  const peopleCountLabel = peopleTotal.toLocaleString();
  // The "All" tab's count must stay the grand total regardless of which tab is selected — summing
  // only the real lifecycle stages (not "investor", which overlaps other stages) gives that,
  // the same way each stage's own badge already does, instead of reusing peopleTotal, which is
  // scoped to whichever tab/filter is currently applied.
  const peopleAllCountLabel = (["prospect", "searcher", "operator", "exited_operator"] as const)
    .reduce((sum, stage) => sum + (lifecycleCounts[stage] ?? 0), 0)
    .toLocaleString();
  const peoplePageCount = Math.max(1, Math.ceil(peopleTotal / peoplePageSize));
  // Funds are loaded in full and filtered in the browser, so they page over the filtered list.
  const fundsPageCount = Math.max(1, Math.ceil(filteredRows.length / fundsPageSize));
  const fundsPage = Math.min(fundsPageRaw, fundsPageCount);
  const pageRows = (view === "funds" || view === "companies") ? filteredRows.slice((fundsPage - 1) * fundsPageSize, fundsPage * fundsPageSize) : filteredRows;
  const footerPage = view === "people" ? peoplePage : fundsPage;
  const footerPageSize = view === "people" ? peoplePageSize : fundsPageSize;
  const footerPageCount = view === "people" ? peoplePageCount : fundsPageCount;
  const footerHasNext = view === "people" ? peopleHasNext : fundsPage < fundsPageCount;
  const footerTotal = view === "people" ? peopleCountLabel : filteredRows.length.toLocaleString();
  function goToPage(page: number) { if (view === "people") setPeoplePage(page); else setFundsPage(page); }
  function changePageSize(size: number) { if (view === "people") { setPeoplePageSize(size); setPeoplePage(1); } else { setFundsPageSize(size); setFundsPage(1); } }
  function openCreate() { setFormError(""); setForm({}); setModal(true); }
  function togglePerson(personId: string) { setSelectedPersonIds((current) => current.includes(personId) ? current.filter((id) => id !== personId) : [...current, personId]); }
  function toggleCurrentPage() { const pageIds = peopleRecords.map((person) => person.id); setSelectedPersonIds((current) => pageIds.every((id) => current.includes(id)) ? current.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...current, ...pageIds]))); }
  function deleteSelected() { if (!selectedPersonIds.length) return; setFormError(""); setDeleteError(""); setPendingDelete({ kind: "people", ids: selectedPersonIds, message: `Delete ${selectedPersonIds.length} ${selectedPersonIds.length === 1 ? "person" : "people"}? This cannot be undone.` }); }
  function deleteOne(personId: string, name: string) { setFormError(""); setDeleteError(""); setPendingDelete({ kind: "people", ids: [personId], message: `Delete ${name}? This cannot be undone.` }); }
  function toggleFund(organizationId: string) { setSelectedFundIds((current) => current.includes(organizationId) ? current.filter((id) => id !== organizationId) : [...current, organizationId]); }
  function toggleCurrentFundsPage() { const pageIds = pageRows.flatMap((row) => row.id ? [row.id] : []); setSelectedFundIds((current) => pageIds.every((id) => current.includes(id)) ? current.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...current, ...pageIds]))); }
  function deleteSelectedFunds() { if (!selectedFundIds.length) return; setDeleteError(""); setPendingDelete({ kind: "funds", ids: selectedFundIds, message: `Delete ${selectedFundIds.length} ${selectedFundIds.length === 1 ? "search fund" : "search funds"}? Their operating companies are kept but unlinked. This cannot be undone.` }); }
  function deleteOneFund(organizationId: string, name: string) { const companies = fundRecords.find((fund) => fund.organization_id === organizationId)?.portfolio_companies ?? []; const companyNote = companies.length ? `${companies.map((company) => company.name).join(", ")} ${companies.length === 1 ? "is" : "are"} kept but unlinked from this fund. ` : ""; setDeleteError(""); setPendingDelete({ kind: "funds", ids: [organizationId], message: `Delete ${name}? ${companyNote}This cannot be undone.` }); }
  function deleteOneCompany(organizationId: string, name: string) { setDeleteError(""); setPendingDelete({ kind: "companies", ids: [organizationId], message: `Delete ${name}? This cannot be undone.` }); }
  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleteError("");
    try {
      if (pendingDelete.kind === "funds") {
        await removeSearchFunds(pendingDelete.ids);
        setSelectedFundIds((current) => current.filter((id) => !pendingDelete.ids.includes(id)));
        setOpenFundId((current) => (current && pendingDelete.ids.includes(current) ? null : current));
        showToast(pendingDelete.ids.length > 1 ? "Search funds deleted." : "Search fund deleted.");
      } else if (pendingDelete.kind === "companies") {
        await removeCompanies(pendingDelete.ids);
        setOpenCompanyId((current) => (current && pendingDelete.ids.includes(current) ? null : current));
        showToast(pendingDelete.ids.length > 1 ? "Operating companies deleted." : "Operating company deleted.");
      } else {
        await removePeople(pendingDelete.ids);
        setSelectedPersonIds((current) => current.filter((id) => !pendingDelete.ids.includes(id)));
        setOpenPersonId((current) => (current && pendingDelete.ids.includes(current) ? null : current));
        showToast(pendingDelete.ids.length > 1 ? "People deleted." : "Person deleted.");
      }
      setPendingDelete(null);
    } catch (error) {
      // Stay open so the reason (e.g. a fund that still has people linked) is visible.
      setDeleteError(error instanceof Error ? error.message : "Could not delete.");
    }
  }
  function toggleColumn(column: string) {
    if (column === config.columns[PINNED_COLUMN_INDEX]) return;
    // Re-add in the canonical order so toggling a column back does not reshuffle the table.
    if (view === "people") setVisiblePeopleColumns(visiblePeopleColumns.includes(column) ? visiblePeopleColumns.filter((item) => item !== column) : configs.people.columns.filter((item) => item === column || visiblePeopleColumns.includes(item)));
    else if (view === "funds") setVisibleFundColumns(visibleFundColumns.includes(column) ? visibleFundColumns.filter((item) => item !== column) : configs.funds.columns.filter((item) => item === column || visibleFundColumns.includes(item)));
  }
  const visiblePeopleColumnSet = useMemo(() => new Set(visiblePeopleColumns), [visiblePeopleColumns]);
  const visibleFundColumnSet = useMemo(() => new Set(visibleFundColumns), [visibleFundColumns]);
  const isColumnVisible = (index: number) => {
    if (view === "companies" || index === PINNED_COLUMN_INDEX) return true;
    const column = config.columns[index];
    if (view === "people") {
      // Each People tab prioritizes a different column set; a column not relevant to the active
      // tab (e.g. Prospect Score outside Prospects, Fund Stage outside Searchers) stays hidden
      // even if the user's column preference has it checked.
      const allowedForTab = PEOPLE_TAB_COLUMNS[lifecycleStage] ?? PEOPLE_TAB_COLUMNS[""];
      return allowedForTab.includes(column) && visiblePeopleColumnSet.has(column);
    }
    return visibleFundColumnSet.has(column);
  };
  const displayedColumns = config.columns.filter((_, index) => isColumnVisible(index));
  function toggleMenu(menu: MenuName) { setOpenMenu((current) => current === menu ? null : menu); }
  function closeMenu() { setOpenMenu(null); }
  function toggleFundsSort(column: string) {
    if (fundsSortColumn === column) { setFundsSortDirection((direction) => direction === "asc" ? "desc" : "asc"); return; }
    setFundsSortColumn(column);
    setFundsSortDirection(column === "Launch date" ? "desc" : "asc");
  }
  function togglePeopleSort(column: string) {
    const key = PEOPLE_SORTABLE_COLUMNS[column];
    if (!key) return;
    const next = (peopleSort === `${key}_asc` ? `${key}_desc` : peopleSort === `${key}_desc` ? "newest" : `${key}_asc`) as PeopleSort;
    setPeopleSort(next);
    setPeoplePage(1);
  }
  function renderPeopleCell(row: Row, value: string, column: string): ReactNode {
    if (value === "—") return <span className="cell-line placeholder">—</span>;
    if (column === "ETA Stage") return <span className={`stage-pill ${stageTone(value)}`}><i />{titleCase(value)}</span>;
    if (column === "Prospect Score") {
      const [score, max] = value.split(" / ");
      const accent = stageTone(row.values[2] ?? "") !== "prospect";
      return <><span className={`score-value ${accent ? "accent" : ""}`}>{score}</span><span className="score-suffix">/ {max}</span></>;
    }
    return value.split("\n").map((line) => <span className="cell-line" key={line}>{line}</span>);
  }
  function renderFundCell(value: string, column: string): ReactNode {
    if (value === "—") return <span className="cell-line placeholder">—</span>;
    if (column === "Status") return <span className={`stage-pill ${FUND_STATUS_TONE[value as FundStatus] ?? "prospect"}`}><i />{value}</span>;
    return value.split("\n").map((line) => <span className="cell-line" key={line}>{line}</span>);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (view !== "companies") { setModal(false); return; }
    const name = form.name?.trim();
    if (!name) { setFormError("Company name is required."); return; }
    setFormError("");
    try {
      const created = await createOrganization(name, "operating_company");
      if (form.sector?.trim()) await updateOrganization(created.id, { industry: form.sector.trim() });
      refreshCompanies();
      setModal(false);
      showToast("Operating company added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not create this company.");
    }
  }
  return <main className="stitch-app">
    <ToastHost />
    <header className="stitch-topbar">
      <button className="top-icon" aria-label="Notifications"><Icon name="bell" /></button>
      <Dropdown
        label={<><span className="user-dot">{actingTeamMember ? actingTeamMember.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase() : "?"}</span><Icon name="chevronDown" size={13} /></>}
        open={actingMenuOpen}
        onToggle={() => setActingMenuOpen((current) => !current)}
        onDismiss={() => setActingMenuOpen(false)}
        menuClassName="acting-as-menu"
      >
        <span className="menu-heading">Acting as</span>
        {teamMembers.length === 0 && <p className="menu-heading">No team members yet.</p>}
        {teamMembers.map((member) => (
          <button type="button" key={member.id} className={member.id === actingTeamMemberId ? "menu-selected" : ""} onClick={() => { setActingTeamMemberId(member.id); setActingMenuOpen(false); }}>
            {member.name}
          </button>
        ))}
      </Dropdown>
    </header>
    <aside className={`stitch-sidebar ${sidebarCollapsed ? "collapsed" : ""}`}><button className="sidebar-toggle" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}><Icon name="chevronRight" size={13} /></button><p className="side-label">INTELLIGENCE & PIPELINE</p><nav>{[...navigation.map((item) => ({ label: item.label, icon: item.icon, view: item.view })), { label: "Activity", icon: "activity" as const }].map((item) =><button key={item.label} className={`side-link ${"view" in item && item.view === view ? "active" : ""}`} onClick={() => { if ("view" in item) { setView(item.view); setOpenPersonId(null); setOpenFundId(null); setOpenCompanyId(null); setFundsTabIndex(0); setFundsPage(1); } }} title={sidebarCollapsed ? item.label : undefined}><Icon name={item.icon} /><span>{item.label}</span></button>)}</nav><div className="side-footer"><span className="side-footer-icon">♡</span><span>Pipeline Shortcuts</span><kbd>⌘P</kbd></div></aside>
    <section className={`stitch-content ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>{openPerson ? <PersonDetail person={openPerson} searchFunds={fundRecords} onBack={() => setOpenPersonId(null)} onEdit={(personId) => setEditPersonId(personId)} onRecordLifecycleEvent={(personId) => setStagePersonId(personId)} onDelete={(personId) => deleteOne(personId, `${openPerson.first_name} ${openPerson.last_name}`)} onOpenSearchFund={(organizationId) => { setView("funds"); setOpenFundId(organizationId); }} /> : openFund ? <SearchFundDetail fund={openFund} onBack={() => setOpenFundId(null)} onEdit={() => setFundModal({ fund: openFund })} onDelete={() => deleteOneFund(openFund.organization_id, openFund.name)} onOpenPerson={(personId) => { setView("people"); setOpenFundId(null); setOpenPersonId(personId); }} onOpenCompany={(organizationId) => { setView("companies"); setOpenFundId(null); setOpenCompanyId(organizationId); }} onFundChanged={refreshSearchFunds} teamMembers={teamMembers} /> : openCompany ? <OperatingCompanyDetail company={openCompany} onBack={() => setOpenCompanyId(null)} onEdit={() => fetchOrganization(openCompany.organization_id).then(setEditingCompanyOrg).catch((error) => showToast(error instanceof Error ? error.message : "Could not load this company."))} onDelete={() => deleteOneCompany(openCompany.organization_id, openCompany.name)} onOpenPerson={(personId) => { setView("people"); setOpenCompanyId(null); setOpenPersonId(personId); }} onOpenSearchFund={(organizationId) => { setView("funds"); setOpenCompanyId(null); setOpenFundId(organizationId); }} onCompanyChanged={refreshCompanies} teamMembers={teamMembers} /> : <><div className="content-head"><div><div className="title-line"><h1>{config.title}</h1><span className="record-badge">{view === "people" ? peopleCountLabel : view === "funds" ? fundRecords.length.toLocaleString() : companyRecords.length.toLocaleString()} records</span>{view === "funds" && <span className="live-badge"><i />Live Pipeline</span>}</div><p>{config.description}</p></div><div className="head-actions"><button className="dark-action" onClick={() => (view === "people" ? setAddPersonOpen(true) : view === "funds" ? setFundModal({}) : openCreate())}><Icon name="plus" /> {config.action}</button></div></div>
      <div className="tabs-band">{config.tabs.map((tab, index) => { const stage = view === "people" ? (["", "prospect", "searcher", "operator", "exited_operator"] as const)[index] : ""; const active = view === "people" ? lifecycleStage === stage : (view === "funds" || view === "companies") ? index === fundsTabIndex : index === 0; const count = view === "people" ? (index === 0 ? peopleAllCountLabel : (lifecycleCounts[stage] ?? 0).toLocaleString()) : view === "funds" ? String(fundRows.filter(FUND_TAB_FILTERS[index]).length) : view === "companies" ? String(companyRows.filter(COMPANY_TAB_FILTERS[index]).length) : config.count; return <button key={tab} className={active ? "selected" : ""} onClick={() => { if (view === "people") { setLifecycleStage(stage); setPeoplePage(1); } else if (view === "funds" || view === "companies") { setFundsTabIndex(index); setFundsPage(1); } }}>{tab}<span>{count}</span></button>; })}</div>
      <div className="control-row"><label className="table-search"><Icon name="search" /><input value={query} onChange={(event) => { setQuery(event.target.value); if (view === "people") { setPeoplePage(1); setSelectedPersonIds([]); } else if (view === "funds") { setFundsPage(1); setSelectedFundIds([]); } else if (view === "companies") { setFundsPage(1); } }} placeholder={config.placeholder} /></label>
        {(view === "people" || view === "funds") &&
          <Dropdown open={openMenu === "filter"} onToggle={() => toggleMenu("filter")} onDismiss={closeMenu} menuClassName="column-menu" label={<><Icon name="filter" />Filter <b>{displayedColumns.length}/{config.columns.length}</b></>}>
              <p className="menu-heading">Visible columns</p>
              {config.columns.map((column, index) => <label key={column}><input type="checkbox" checked={isColumnVisible(index)} disabled={index === PINNED_COLUMN_INDEX} onChange={() => toggleColumn(column)} />{column}{index === PINNED_COLUMN_INDEX && <small>Pinned</small>}</label>)}
            </Dropdown>}
        {view === "people" && selectedPersonIds.length > 0 && <button type="button" className="danger-action" onClick={deleteSelected}>Delete {selectedPersonIds.length}</button>}{view === "funds" && selectedFundIds.length > 0 && <button type="button" className="danger-action" onClick={deleteSelectedFunds}>Delete {selectedFundIds.length}</button>}</div>
      {view === "people" && peopleError && <p className="form-error">{peopleError}</p>}{view === "funds" && fundsError && <p className="form-error">{fundsError}</p>}{view === "companies" && companiesError && <p className="form-error">{companiesError}</p>}<div className={`data-card ${view}`}><div className="table-scroll"><table><thead><tr><th className="check-col">{view === "people" ? <input className="table-checkbox" type="checkbox" checked={peopleRecords.length > 0 && peopleRecords.every((person) => selectedPersonIds.includes(person.id))} onChange={toggleCurrentPage} aria-label="Select all people on this page" /> : view === "funds" ? <input className="table-checkbox" type="checkbox" checked={pageRows.length > 0 && pageRows.every((row) => row.id && selectedFundIds.includes(row.id))} onChange={toggleCurrentFundsPage} aria-label="Select all search funds on this page" /> : <span className="checkbox" />}</th>{displayedColumns.map((column) => { const peopleSortKey = view === "people" ? PEOPLE_SORTABLE_COLUMNS[column] : undefined; const peopleActive = peopleSortKey ? peopleSort.startsWith(`${peopleSortKey}_`) : false; return <th key={column} data-col={view === "people" || view === "funds" ? columnSlug(column) : undefined}>{column}{view === "funds" && <button type="button" className={`sort-arrow ${fundsSortColumn === column ? "active" : ""}`} onClick={() => toggleFundsSort(column)} aria-label={`Sort by ${column}`}>{fundsSortColumn === column ? (fundsSortDirection === "asc" ? "↑" : "↓") : "↕"}</button>}{peopleSortKey && <button type="button" className={`sort-arrow ${peopleActive ? "active" : ""}`} onClick={() => togglePeopleSort(column)} aria-label={`Sort by ${column}`}>{peopleActive ? (peopleSort.endsWith("_asc") ? "↑" : "↓") : "↕"}</button>}</th>; })}{(view === "people" || view === "funds" || view === "companies") && <th className="actions-col"><span className="visually-hidden">Row actions</span></th>}</tr></thead><tbody>{pageRows.map((row) => <tr key={row.id ?? row.name}><td className="check-col">{(view === "people" || view === "funds") && row.id ? <input className="table-checkbox" type="checkbox" checked={(view === "people" ? selectedPersonIds : selectedFundIds).includes(row.id)} onChange={() => (view === "people" ? togglePerson(row.id!) : toggleFund(row.id!))} aria-label={`Select ${row.name}`} /> : <span className="checkbox" />}</td><td className={`primary-cell ${(view === "people" || view === "funds" || view === "companies") && row.id ? "clickable" : ""}`} onClick={() => { if (!row.id) return; if (view === "people") setOpenPersonId(row.id); else if (view === "funds") setOpenFundId(row.id); else if (view === "companies") setOpenCompanyId(row.id); }}><span className="person-avatar" style={{ background: row.color }}>{row.initials ?? row.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><strong title={row.name}>{row.name}</strong>{view !== "people" && <Icon name="chevronRight" size={14} />}{row.stage && <small>{row.stage}</small>}</td>{row.values.map((value, index) => { const column = config.columns[index + 1]; const peopleAccent = view === "people" && (column === "LinkedIn" || ((column === "Search Fund" || column === "Operating Co") && value !== "—")); const nonPeopleAccent = view !== "people" && (index === 1 || index === 2); return isColumnVisible(index + 1) && <td key={`${row.id ?? row.name}-${index}`} data-col={view === "people" || view === "funds" ? columnSlug(column) : undefined} className={peopleAccent || nonPeopleAccent ? "accent-cell" : ""}>{view === "people" && column === "LinkedIn" && row.id && peopleRecords?.find((person) => person.id === row.id)?.linkedin_url ? <a className="linkedin-link" href={peopleRecords.find((person) => person.id === row.id)?.linkedin_url ?? "#"} target="_blank" rel="noreferrer">↗ Profile</a> : view === "people" ? renderPeopleCell(row, value, column) : view === "funds" ? renderFundCell(value, column) : value.split("\n").map((line) => <span className="cell-line" key={line}>{line}</span>)}</td>; })}{view === "people" && <td className="actions-cell">{row.id && <Dropdown label={<span className="row-menu-dots">···</span>} open={openRowMenuId === row.id} onToggle={() => setOpenRowMenuId((current) => current === row.id ? null : row.id!)} onDismiss={() => setOpenRowMenuId(null)} menuClassName="row-actions-menu"><button type="button" onClick={() => { setOpenRowMenuId(null); setStagePersonId(row.id!); }}>Update Stage</button><button type="button" onClick={() => { setOpenRowMenuId(null); setEditPersonId(row.id!); }}>Edit</button><button type="button" className="danger-item" onClick={() => { setOpenRowMenuId(null); deleteOne(row.id!, row.name); }} aria-label={`Delete ${row.name}`}>Delete</button></Dropdown>}</td>}{view === "funds" && <td className="actions-cell">{row.id && <Dropdown label={<span className="row-menu-dots">···</span>} open={openRowMenuId === row.id} onToggle={() => setOpenRowMenuId((current) => current === row.id ? null : row.id!)} onDismiss={() => setOpenRowMenuId(null)} menuClassName="row-actions-menu"><button type="button" onClick={() => { setOpenRowMenuId(null); setFundModal({ fund: fundRecords.find((fund) => fund.organization_id === row.id) }); }}>Edit</button><button type="button" className="danger-item" onClick={() => { setOpenRowMenuId(null); deleteOneFund(row.id!, row.name); }} aria-label={`Delete ${row.name}`}>Delete</button></Dropdown>}</td>}{view === "companies" && <td className="actions-cell">{row.id && <Dropdown label={<span className="row-menu-dots">···</span>} open={openRowMenuId === row.id} onToggle={() => setOpenRowMenuId((current) => current === row.id ? null : row.id!)} onDismiss={() => setOpenRowMenuId(null)} menuClassName="row-actions-menu"><button type="button" onClick={() => { setOpenRowMenuId(null); fetchOrganization(row.id!).then(setEditingCompanyOrg).catch((error) => showToast(error instanceof Error ? error.message : "Could not load this company.")); }}>Edit</button><button type="button" className="danger-item" onClick={() => { setOpenRowMenuId(null); deleteOneCompany(row.id!, row.name); }} aria-label={`Delete ${row.name}`}>Delete</button></Dropdown>}</td>}</tr>)}</tbody></table></div><footer className="data-footer"><span>Showing <b>{pageRows.length ? (footerPage - 1) * footerPageSize + 1 : 0}–{(footerPage - 1) * footerPageSize + pageRows.length}</b> of {footerTotal} {config.title.toLowerCase()}</span><label className="per-page">Per page: <select value={footerPageSize} onChange={(event) => changePageSize(Number(event.target.value))}>{PEOPLE_PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}</select></label><div className="pager"><button disabled={footerPage === 1} onClick={() => goToPage(Math.max(1, footerPage - 1))}>‹</button>{Array.from({ length: footerPageCount }, (_, index) => index + 1).map((page) => <button key={page} className={page === footerPage ? "current" : ""} onClick={() => goToPage(page)}>{page}</button>)}<button disabled={!footerHasNext} onClick={() => goToPage(footerPage + 1)}>›</button></div></footer></div>
    </>}</section>
    {modal && <div className="modal-backdrop" onMouseDown={() => setModal(false)}><section className="stitch-modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}><div className="modal-title"><div><span>NEW RECORD</span><h2>{config.action}</h2></div><button onClick={() => setModal(false)} aria-label="Close">×</button></div><form onSubmit={submit}>{config.fields.map((field) => <label key={field.key}>{field.label}{field.type === "select" ? <select value={form[field.key] ?? ""} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} required><option value="">{field.placeholder}</option>{field.options?.map((option) => <option key={option} value={option}>{option.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}</option>)}</select> : <input type={field.type ?? "text"} min={field.type === "number" ? 0 : undefined} max={field.type === "number" ? 5 : undefined} value={form[field.key] ?? ""} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} placeholder={field.placeholder} required={field.key === "first_name" || field.key === "last_name"} />}</label>)}{formError && <p className="form-error">{formError}</p>}<div className="modal-buttons"><button type="button" className="light-action" onClick={() => setModal(false)}>Cancel</button><button className="dark-action">Create record</button></div></form></section></div>}
    {pendingDelete && <div className="modal-backdrop" onMouseDown={() => setPendingDelete(null)}><section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}><div className="modal-title"><div><span>CONFIRM DELETE</span><h2>Are you sure?</h2></div><button onClick={() => setPendingDelete(null)} aria-label="Close">×</button></div><p>{pendingDelete.message}</p>{deleteError && <p className="form-error">{deleteError}</p>}<div className="modal-buttons"><button type="button" className="light-action" onClick={() => setPendingDelete(null)}>Cancel</button><button type="button" className="danger-action confirm-delete" onClick={confirmDelete}>Delete</button></div></section></div>}
    {stagePerson && <LifecycleModal person={stagePerson} onClose={() => setStagePersonId(null)} onChanged={(person) => { applyStageChange(person); showToast("Stage updated."); }} />}
    {fundModal && <SearchFundModal key={fundModal.fund?.organization_id ?? "new"} fund={fundModal.fund} existingFunds={fundRecords} onClose={() => setFundModal(null)} onSave={saveSearchFund} onFundChanged={refreshSearchFunds} onViewExisting={(organizationId) => { setFundModal(null); setView("funds"); setOpenFundId(organizationId); }} />}
    {addPersonOpen && <AddPersonModal onClose={() => setAddPersonOpen(false)} onCreated={(person) => addPerson(person)} />}
    {editPerson && <EditPersonModal key={editPerson.id} person={editPerson} onClose={() => setEditPersonId(null)} onSaved={(person) => { replacePerson(person); showToast("Person updated."); }} />}
    {editingCompanyOrg && <EditOperatingCompanyModal key={editingCompanyOrg.id} company={editingCompanyOrg} onClose={() => setEditingCompanyOrg(null)} onSaved={() => { setEditingCompanyOrg(null); refreshCompanies(); showToast("Operating company updated."); }} />}
  </main>;
}
