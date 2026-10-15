"use client";

import { ReactNode, useEffect, useMemo, useState } from "react";

import AddOperatingCompanyModal from "@/components/add-operating-company-modal";
import AddPersonModal from "@/components/add-person-modal";
import EditOperatingCompanyModal from "@/components/edit-operating-company-modal";
import EditPersonModal from "@/components/edit-person-modal";
import ActingMemberPrompt from "@/components/acting-member-prompt";
import ExitCompanyModal from "@/components/exit-company-modal";
import SetSectorModal from "@/components/set-sector-modal";
import OperatingCompanyDetail from "@/components/operating-company-detail";
import PersonDetail from "@/components/person-detail";
import Dropdown, { MenuHeading, MenuItem } from "@/components/dropdown";
import LifecycleModal from "@/components/lifecycle-modal";
import SearchFundModal from "@/components/search-fund-modal";
import SearchFundDetail from "@/components/search-fund-detail";
import { showToast, ToastHost } from "@/components/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import form from "@/components/ui/form.module.css";
import { StagePill } from "@/components/ui/stage-pill";
import { useOperatingCompanies } from "@/features/operating-companies/use-operating-companies";
import { OperatingCompanyRecord } from "@/features/operating-companies/types";
import { fetchOrganization, OrganizationRecord } from "@/features/organizations/api";
import { PEOPLE_PAGE_SIZE, PEOPLE_PAGE_SIZE_OPTIONS, usePeople } from "@/features/people/use-people";
import { fetchPerson, fetchTeamMembers, PeopleSort } from "@/features/people/api";
import { LIFECYCLE_STAGES } from "@/features/people/lifecycle";
import { LifecyclePeriod, PersonRecord, TeamMember } from "@/features/people/types";
import { useSearchFunds } from "@/features/search-funds/use-search-funds";
import { COMMITMENT_STATUS_LABELS, FUND_PHASE_LABEL, fundStatus, FundStatus, FUND_STATUS_TONE, SEARCH_TYPE_LABELS, SearchFundRecord } from "@/features/search-funds/types";
import { useActingTeamMember, useOperatingCompanyColumnPreference, usePeopleColumnPreference, useSearchFundColumnPreference } from "@/features/people/view-preferences";
import { useWorkspaceName } from "@/features/workspace/workspace-context";
import { withFirmName } from "@/features/workspace/labels";
import { cx } from "@/lib/cx";

import styles from "./crm-workspace.module.css";

type View = "people" | "funds" | "companies";
type MenuName = "filter" | "company-filters";
type IconName = "bell" | "building" | "chevronDown" | "chevronRight" | "clock" | "filter" | "grid" | "home" | "layout" | "link" | "plus" | "search" | "users";

type Row = { id?: string; name: string; values: string[]; color: string; initials?: string; stage?: string; backedByHomeFirm?: boolean; searchText?: string; sortKeys?: Record<string, string> };
type PageConfig = { title: string; count: string; description: string; tabs: string[]; columns: string[]; placeholder: string; action: string };

const configs: Record<View, PageConfig> = {
  people: { title: "People", count: "0", description: "Searchers, operators, prospects, and ETA ecosystem talent", tabs: ["All", "Prospects", "Searchers", "Operators", "Exited Operators"], columns: ["Name", "Email", "LinkedIn", "ETA Stage", "Country", "Lead(s)", "Last Contact", "Prospect Score", "Lead Source", "Search Fund", "Fund Stage", "Launch Date", "Operating Co", "Sector", "Acquisition Date"], placeholder: "Search by name, MBA school, search fund, firm...", action: "Add Person" },
  funds: { title: "Search Funds", count: "0", description: "Traditional, self-funded, accelerator & alternative search vehicles across North America & Europe", tabs: ["All", "Searching", "Acquired", "Concluded", "GAP Search Funds", "{firm} Invested"], columns: ["Search fund name", "Searcher(s)", "Status", "Search fund type", "Launch date", "GAP search fund", "Partnered search", "Commitment status", "Investors", "Operating Companies"], placeholder: "Search search fund name, searchers, location, investors...", action: "Add Search Fund" },
  companies: { title: "Operating Companies", count: "0", description: "Portfolio & target companies acquired via Entrepreneurship Through Acquisition (ETA).", tabs: ["All", "Active", "{firm} Backed", "Exited"], columns: ["Company name", "Search fund", "Operator(s)", "Acquired on", "Investors", "Board members", "Sector", "Headquarters", "Website"], placeholder: "Search operating companies, sectors, operators...", action: "Add Company" },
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
  (row) => Boolean(row.backedByHomeFirm),
  (row) => row.stage === "exited",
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
  "": ["Name", "Email", "LinkedIn", "ETA Stage", "Country", "Lead(s)", "Last Contact", "Search Fund", "Operating Co"],
  prospect: ["Name", "Email", "Country", "Prospect Score", "Lead Source", "Lead(s)", "Last Contact"],
  searcher: ["Name", "Email", "Search Fund", "Fund Stage", "Launch Date", "Country", "Lead(s)", "Last Contact"],
  operator: ["Name", "Operating Co", "Search Fund", "Sector", "Acquisition Date", "Lead(s)", "Last Contact"],
  exited_operator: ["Name", "Operating Co", "Search Fund", "Sector", "Acquisition Date", "Lead(s)", "Last Contact"],
};
/** One predicate per Search Funds tab, in the same order as `configs.funds.tabs`. */
const FUND_TAB_FILTERS: ((row: Row) => boolean)[] = [
  () => true,
  (row) => row.values[1] === "Searching",
  (row) => row.values[1] === "Acquired",
  (row) => row.values[1] === "Concluded",
  (row) => row.values[4] === "Yes",
  (row) => row.backedByHomeFirm === true,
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
      person.leads?.length ? person.leads.join(", ") : "—",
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
    backedByHomeFirm: fund.backed_by_home_firm,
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

/** Column order: Search fund, Operator(s), Acquired on, Investors, Board members, Sector, Headquarters, Website. */
function companyRow(company: OperatingCompanyRecord, index: number): Row {
  return {
    id: company.organization_id,
    name: company.name,
    backedByHomeFirm: company.backed_by_home_firm,
    stage: company.status,
    // Sorting "Acquired on" by its text ("Sep 2026") would put it in alphabetical order.
    sortKeys: { "Acquired on": company.acquired_on ?? "" },
    values: [
      company.parent_organization_name ?? "—",
      company.operators.length ? company.operators.map((operator) => operator.name).join(" & ") : "—",
      fundLaunchLabel(company.acquired_on),
      company.investor_count > 0 ? String(company.investor_count) : "—",
      company.board_member_count > 0 ? String(company.board_member_count) : "—",
      company.industry ?? "—",
      company.headquarters_display ?? "—",
      company.website ? company.website.replace(/^https?:\/\//, "").replace(/\/$/, "") : "—",
    ],
    // Investors and Board members show only counts, but typing a related name still finds the company.
    searchText: [...company.investors, ...company.board_members, company.industry_detail ?? ""].join(" "),
    color: index % 2 === 0 ? "#e1dcff" : "#dbeaff",
  };
}

const COMPANY_COUNT_COLUMNS = new Set(["Investors", "Board members"]);
/** What a company row sorts by for `column`; null for an empty cell. */
function companySortKey(row: Row, column: string): string | number | null {
  const explicit = row.sortKeys?.[column];
  if (explicit !== undefined) return explicit || null;
  const index = configs.companies.columns.indexOf(column);
  const value = index <= 0 ? row.name : row.values[index - 1] ?? "";
  if (value === "—" || value === "") return null;
  return COMPANY_COUNT_COLUMNS.has(column) ? Number(value) : value.toLowerCase();
}
/** Empty cells sort last whichever way the column is ordered, so gaps never crowd the top. */
function compareCompanyRows(a: Row, b: Row, column: string, direction: "asc" | "desc"): number {
  const keyA = companySortKey(a, column);
  const keyB = companySortKey(b, column);
  if (keyA === null && keyB === null) return a.name.localeCompare(b.name);
  if (keyA === null) return 1;
  if (keyB === null) return -1;
  const result = typeof keyA === "number" && typeof keyB === "number" ? keyA - keyB : String(keyA).localeCompare(String(keyB));
  return (direction === "asc" ? result : -result) || a.name.localeCompare(b.name);
}

type CompanyFilters = { fund: string; sector: string; operators: "" | "with" | "without"; investor: string };
/** `fund` is "" for any, "none" for companies no fund has acquired, otherwise a fund's organization id. */
const NO_COMPANY_FILTERS: CompanyFilters = { fund: "", sector: "", operators: "", investor: "" };

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>, building: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2" /></>, chevronDown: <path d="m6 9 6 6 6-6" />, chevronRight: <path d="m9 18 6-6-6-6" />, clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>, filter: <path d="M4 5h16M7 12h10m-7 7h4" />, grid: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>, home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></>, layout: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M9 10h12" /></>, link: <><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.1 1.1" /><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.1-1.1" /></>, plus: <><path d="M12 5v14M5 12h14" /></>, search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4 4" /></>, users: <><path d="M16 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-3A4.5 4.5 0 0 0 4 18.5V20" /><circle cx="10" cy="7" r="3" /><path d="M16 4.5a3 3 0 0 1 0 5.8" /></>,
  };
  return <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function CrmWorkspace() {
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [teamMembersLoaded, setTeamMembersLoaded] = useState(false);
  const [actingTeamMemberId, setActingTeamMemberId] = useActingTeamMember();
  const [actingMenuOpen, setActingMenuOpen] = useState(false);
  useEffect(() => {
    fetchTeamMembers()
      .then((members) => { setTeamMembers(members); setTeamMembersLoaded(members.length > 0); })
      .catch(() => undefined);
  }, []);
  const actingTeamMember = teamMembers.find((member) => member.id === actingTeamMemberId) ?? null;

  const [view, setView] = useState<View>("people");
  const [query, setQuery] = useState("");
  const [editPersonId, setEditPersonId] = useState<string | null>(null);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [openPersonFallback, setOpenPersonFallback] = useState<PersonRecord | null>(null);
  const [openFundId, setOpenFundId] = useState<string | null>(null);
  const [lifecycleStage, setLifecycleStage] = useState("");
  const [missingDatesOnly, setMissingDatesOnly] = useState(false);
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
  const workspaceName = useWorkspaceName();
  const config = useMemo(() => {
    const base = configs[view];
    return { ...base, tabs: base.tabs.map((tab) => withFirmName(tab, workspaceName)) };
  }, [view, workspaceName]);
  const { items: peopleRecords, total: peopleTotal, lifecycle_counts: lifecycleCounts, page: peoplePage, has_next: peopleHasNext, setPage: setPeoplePage, add: addPerson, remove: removePeople, replace: replacePerson, applyStageChange, error: peopleError } = usePeople(query, lifecycleStage, peopleSort, peoplePageSize, missingDatesOnly);
  const { items: fundRecords, error: fundsError, save: saveSearchFund, remove: removeSearchFunds, refresh: refreshSearchFunds } = useSearchFunds();
  const fundRows = useMemo(() => fundRecords.map(fundRow), [fundRecords]);
  const { items: companyRecords, loaded: companiesLoaded, error: companiesError, remove: removeCompanies, refresh: refreshCompanies } = useOperatingCompanies();
  const companyRows = useMemo(() => companyRecords.map(companyRow), [companyRecords]);
  const [openCompanyId, setOpenCompanyId] = useState<string | null>(null);
  const [companiesSortColumn, setCompaniesSortColumn] = useState("Company name");
  const [companiesSortDirection, setCompaniesSortDirection] = useState<"asc" | "desc">("asc");
  const [companyFilters, setCompanyFilters] = useState<CompanyFilters>(NO_COMPANY_FILTERS);
  const activeCompanyFilterCount = Object.values(companyFilters).filter(Boolean).length;
  const companyFundOptions = useMemo(
    () => Array.from(new Map(companyRecords.flatMap((company) => company.parent_organization_id && company.parent_organization_name ? [[company.parent_organization_id, company.parent_organization_name] as const] : [])).entries()).sort((a, b) => a[1].localeCompare(b[1])),
    [companyRecords],
  );
  const companySectorOptions = useMemo(
    () => Array.from(new Set(companyRecords.flatMap((company) => company.industry ? [company.industry] : []))).sort((a, b) => a.localeCompare(b)),
    [companyRecords],
  );
  const companyInvestorOptions = useMemo(
    () => Array.from(new Set(companyRecords.flatMap((company) => company.investors))).sort((a, b) => a.localeCompare(b)),
    [companyRecords],
  );
  const companyFilterMatches = useMemo(() => new Set(companyRecords.filter((company) => {
    if (companyFilters.fund === "none" ? company.parent_organization_id : companyFilters.fund && company.parent_organization_id !== companyFilters.fund) return false;
    if (companyFilters.sector && company.industry !== companyFilters.sector) return false;
    if (companyFilters.operators === "with" && company.operators.length === 0) return false;
    if (companyFilters.operators === "without" && company.operators.length > 0) return false;
    if (companyFilters.investor === "none" ? company.investors.length > 0 : companyFilters.investor === "any" ? company.investors.length === 0 : companyFilters.investor && !company.investors.includes(companyFilters.investor)) return false;
    return true;
  }).map((company) => company.organization_id)), [companyRecords, companyFilters]);
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
  const [addCompanyOpen, setAddCompanyOpen] = useState(false);
  const [bulkExitOpen, setBulkExitOpen] = useState(false);
  const [bulkSectorOpen, setBulkSectorOpen] = useState(false);
  const [visibleCompanyColumns, setVisibleCompanyColumns] = useOperatingCompanyColumnPreference(configs.companies.columns);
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

  // Restore a deep link (?person=<id>, ?fund=<id> or ?company=<id>) on first load, e.g. from a copied link. This
  // has to run after mount (the URL isn't known during server rendering), so it syncs from
  // `window` once rather than computing state during render.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const personId = params.get("person");
    const fundId = params.get("fund");
    const companyId = params.get("company");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the initial browser URL, not a derived-state loop
    if (personId) setOpenPersonId(personId);
    if (fundId) { setOpenFundId(fundId); setView("funds"); }
    if (companyId) { setOpenCompanyId(companyId); setView("companies"); }
  }, []);

  // A link to a company that no longer exists (deleted, or a mistyped id) would otherwise leave an
  // open-but-empty state behind the list and keep the dead id in the address bar.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears a stale id once the list has loaded and doesn't contain it
    if (companiesLoaded && openCompanyId && !companyRecords.some((company) => company.organization_id === openCompanyId)) setOpenCompanyId(null);
  }, [companiesLoaded, openCompanyId, companyRecords]);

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
    if (openCompanyId) params.set("company", openCompanyId);
    else params.delete("company");
    const query = params.toString();
    window.history.replaceState(null, "", query ? `${window.location.pathname}?${query}` : window.location.pathname);
  }, [openPersonId, openFundId, openCompanyId]);
  const filteredRows = useMemo(() => {
    const matched = (view === "people" ? peopleRows : view === "funds" ? fundRows : view === "companies" ? companyRows : rows[view]).filter((row) => {
      if (view === "people") return true;
      if (view === "funds" && !FUND_TAB_FILTERS[fundsTabIndex](row)) return false;
      if (view === "companies" && !COMPANY_TAB_FILTERS[fundsTabIndex](row)) return false;
      if (view === "companies" && !companyFilterMatches.has(row.id ?? "")) return false;
      return `${row.name} ${row.values.join(" ")} ${row.searchText ?? ""}`.toLowerCase().includes(query.toLowerCase());
    });
    if (view === "companies") return [...matched].sort((a, b) => compareCompanyRows(a, b, companiesSortColumn, companiesSortDirection));
    if (view !== "funds") return matched;
    return [...matched].sort((a, b) => compareFundRows(a, b, fundsSortColumn, fundsSortDirection));
  }, [peopleRows, fundRows, companyRows, companyFilterMatches, query, view, fundsTabIndex, fundsSortColumn, fundsSortDirection, companiesSortColumn, companiesSortDirection]);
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
  function togglePerson(personId: string) { setSelectedPersonIds((current) => current.includes(personId) ? current.filter((id) => id !== personId) : [...current, personId]); }
  function toggleCurrentPage() { const pageIds = peopleRecords.map((person) => person.id); setSelectedPersonIds((current) => pageIds.every((id) => current.includes(id)) ? current.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...current, ...pageIds]))); }
  function deleteSelected() { if (!selectedPersonIds.length) return; setDeleteError(""); setPendingDelete({ kind: "people", ids: selectedPersonIds, message: `Delete ${selectedPersonIds.length} ${selectedPersonIds.length === 1 ? "person" : "people"}? This cannot be undone.` }); }
  function deleteOne(personId: string, name: string) { setDeleteError(""); setPendingDelete({ kind: "people", ids: [personId], message: `Delete ${name}? This cannot be undone.` }); }
  function toggleFund(organizationId: string) { setSelectedFundIds((current) => current.includes(organizationId) ? current.filter((id) => id !== organizationId) : [...current, organizationId]); }
  function toggleCurrentFundsPage() { const pageIds = pageRows.flatMap((row) => row.id ? [row.id] : []); setSelectedFundIds((current) => pageIds.every((id) => current.includes(id)) ? current.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...current, ...pageIds]))); }
  function deleteSelectedFunds() { if (!selectedFundIds.length) return; setDeleteError(""); setPendingDelete({ kind: "funds", ids: selectedFundIds, message: `Delete ${selectedFundIds.length} ${selectedFundIds.length === 1 ? "search fund" : "search funds"}? Their operating companies are kept but unlinked. This cannot be undone.` }); }
  function deleteOneFund(organizationId: string, name: string) { const companies = fundRecords.find((fund) => fund.organization_id === organizationId)?.portfolio_companies ?? []; const companyNote = companies.length ? `${companies.map((company) => company.name).join(", ")} ${companies.length === 1 ? "is" : "are"} kept but unlinked from this fund. ` : ""; setDeleteError(""); setPendingDelete({ kind: "funds", ids: [organizationId], message: `Delete ${name}? ${companyNote}This cannot be undone.` }); }
  function toggleCompany(organizationId: string) { setSelectedCompanyIds((current) => current.includes(organizationId) ? current.filter((id) => id !== organizationId) : [...current, organizationId]); }
  function toggleCurrentCompaniesPage() { const pageIds = pageRows.flatMap((row) => row.id ? [row.id] : []); setSelectedCompanyIds((current) => pageIds.every((id) => current.includes(id)) ? current.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...current, ...pageIds]))); }
  function deleteSelectedCompanies() { if (!selectedCompanyIds.length) return; setDeleteError(""); setPendingDelete({ kind: "companies", ids: selectedCompanyIds, message: `Delete ${selectedCompanyIds.length} ${selectedCompanyIds.length === 1 ? "operating company" : "operating companies"}? This cannot be undone.` }); }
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
        setSelectedCompanyIds((current) => current.filter((id) => !pendingDelete.ids.includes(id)));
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
    else if (view === "companies") setVisibleCompanyColumns(visibleCompanyColumns.includes(column) ? visibleCompanyColumns.filter((item) => item !== column) : configs.companies.columns.filter((item) => item === column || visibleCompanyColumns.includes(item)));
    else if (view === "funds") setVisibleFundColumns(visibleFundColumns.includes(column) ? visibleFundColumns.filter((item) => item !== column) : configs.funds.columns.filter((item) => item === column || visibleFundColumns.includes(item)));
  }
  const visiblePeopleColumnSet = useMemo(() => new Set(visiblePeopleColumns), [visiblePeopleColumns]);
  const visibleFundColumnSet = useMemo(() => new Set(visibleFundColumns), [visibleFundColumns]);
  const visibleCompanyColumnSet = useMemo(() => new Set(visibleCompanyColumns), [visibleCompanyColumns]);
  const isColumnVisible = (index: number) => {
    if (index === PINNED_COLUMN_INDEX) return true;
    const column = config.columns[index];
    if (view === "companies") return visibleCompanyColumnSet.has(column);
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
  function toggleCompaniesSort(column: string) {
    if (companiesSortColumn === column) { setCompaniesSortDirection((direction) => direction === "asc" ? "desc" : "asc"); return; }
    setCompaniesSortColumn(column);
    setCompaniesSortDirection(column === "Acquired on" ? "desc" : "asc");
  }
  function changeCompanyFilters(next: Partial<CompanyFilters>) { setCompanyFilters((current) => ({ ...current, ...next })); setFundsPage(1); setSelectedCompanyIds([]); }
  function togglePeopleSort(column: string) {
    const key = PEOPLE_SORTABLE_COLUMNS[column];
    if (!key) return;
    const next = (peopleSort === `${key}_asc` ? `${key}_desc` : peopleSort === `${key}_desc` ? "newest" : `${key}_asc`) as PeopleSort;
    setPeopleSort(next);
    setPeoplePage(1);
  }
  function renderPeopleCell(row: Row, value: string, column: string): ReactNode {
    if (value === "—") return <span className={cx(styles.cellLine, styles.placeholder)}>—</span>;
    if (column === "ETA Stage") return <StagePill tone={stageTone(value)}>{titleCase(value)}</StagePill>;
    if (column === "Prospect Score") {
      const [score, max] = value.split(" / ");
      const accent = stageTone(row.values[2] ?? "") !== "prospect";
      return <><span className={cx(styles.scoreValue, accent && styles.accent)}>{score}</span><span className={styles.scoreSuffix}>/ {max}</span></>;
    }
    return value.split("\n").map((line) => <span className={styles.cellLine} key={line}>{line}</span>);
  }
  function renderFundCell(value: string, column: string): ReactNode {
    if (value === "—") return <span className={cx(styles.cellLine, styles.placeholder)}>—</span>;
    if (column === "Status") return <StagePill tone={FUND_STATUS_TONE[value as FundStatus] ?? "prospect"}>{value}</StagePill>;
    return value.split("\n").map((line) => <span className={styles.cellLine} key={line}>{line}</span>);
  }
  return <main className={styles.app}>
    <ToastHost />
    {teamMembersLoaded && !actingTeamMember && <ActingMemberPrompt teamMembers={teamMembers} onChoose={setActingTeamMemberId} />}
    <header className={styles.topbar}>
      {workspaceName && <span className={styles.workspaceName}>{workspaceName}</span>}
      <button className={styles.topIcon} aria-label="Notifications"><Icon name="bell" /></button>
      <Dropdown
        label={<><span className={styles.userDot}>{actingTeamMember ? actingTeamMember.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase() : "?"}</span><Icon name="chevronDown" size={13} /></>}
        open={actingMenuOpen}
        onToggle={() => setActingMenuOpen((current) => !current)}
        onDismiss={() => setActingMenuOpen(false)}
        variant="ghost"
        menuClassName={styles.actingAsMenu}
      >
        <MenuHeading as="span">Acting as</MenuHeading>
        {teamMembers.length === 0 && <MenuHeading>No team members yet.</MenuHeading>}
        {teamMembers.map((member) => (
          <MenuItem key={member.id} selected={member.id === actingTeamMemberId} onClick={() => { setActingTeamMemberId(member.id); setActingMenuOpen(false); }}>
            {member.name}
          </MenuItem>
        ))}
      </Dropdown>
    </header>
    <aside className={cx(styles.sidebar, sidebarCollapsed && styles.collapsed)}><button className={styles.sidebarToggle} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}><Icon name="chevronRight" size={13} /></button><p className={styles.sideLabel}>INTELLIGENCE & PIPELINE</p><nav>{navigation.map((item) =><button key={item.label} className={cx(styles.sideLink, item.view === view && styles.active)} onClick={() => { setView(item.view); setOpenPersonId(null); setOpenFundId(null); setOpenCompanyId(null); setFundsTabIndex(0); setFundsPage(1); }} title={sidebarCollapsed ? item.label : undefined}><Icon name={item.icon} /><span>{item.label}</span></button>)}</nav><div className={styles.sideFooter}><span className={styles.sideFooterIcon}>♡</span><span>Pipeline Shortcuts</span><kbd>⌘P</kbd></div></aside>
    <section className={cx(styles.content, sidebarCollapsed && styles.sidebarCollapsed)}>{openPerson ? <PersonDetail person={openPerson} searchFunds={fundRecords} onBack={() => setOpenPersonId(null)} onEdit={(personId) => setEditPersonId(personId)} onRecordLifecycleEvent={(personId) => setStagePersonId(personId)} onDelete={(personId) => deleteOne(personId, `${openPerson.first_name} ${openPerson.last_name}`)} onOpenSearchFund={(organizationId) => { setView("funds"); setOpenFundId(organizationId); }} onPersonChanged={replacePerson} /> : openFund ? <SearchFundDetail fund={openFund} onBack={() => setOpenFundId(null)} onEdit={() => setFundModal({ fund: openFund })} onDelete={() => deleteOneFund(openFund.organization_id, openFund.name)} onOpenPerson={(personId) => { setView("people"); setOpenFundId(null); setOpenPersonId(personId); }} onOpenCompany={(organizationId) => { setView("companies"); setOpenFundId(null); setOpenCompanyId(organizationId); }} onFundChanged={refreshSearchFunds} teamMembers={teamMembers} /> : openCompany ? <OperatingCompanyDetail company={openCompany} onBack={() => setOpenCompanyId(null)} onEdit={() => fetchOrganization(openCompany.organization_id).then(setEditingCompanyOrg).catch((error) => showToast(error instanceof Error ? error.message : "Could not load this company."))} onDelete={() => deleteOneCompany(openCompany.organization_id, openCompany.name)} onOpenPerson={(personId) => { setView("people"); setOpenCompanyId(null); setOpenPersonId(personId); }} onOpenSearchFund={(organizationId) => { setView("funds"); setOpenCompanyId(null); setOpenFundId(organizationId); }} onCompanyChanged={refreshCompanies} teamMembers={teamMembers} /> : <><div className={styles.contentHead}><div><div className={styles.titleLine}><h1>{config.title}</h1><span className={styles.recordBadge}>{view === "people" ? peopleCountLabel : view === "funds" ? fundRecords.length.toLocaleString() : companyRecords.length.toLocaleString()} records</span>{view === "funds" && <span className={styles.liveBadge}><i />Live Pipeline</span>}</div><p>{config.description}</p></div><div className={styles.headActions}><button className="dark-action" onClick={() => (view === "people" ? setAddPersonOpen(true) : view === "funds" ? setFundModal({}) : setAddCompanyOpen(true))}><Icon name="plus" /> {config.action}</button></div></div>
      <div className={styles.tabsBand}>{config.tabs.map((tab, index) => { const stage = view === "people" ? (["", "prospect", "searcher", "operator", "exited_operator"] as const)[index] : ""; const active = view === "people" ? lifecycleStage === stage : (view === "funds" || view === "companies") ? index === fundsTabIndex : index === 0; const count = view === "people" ? (index === 0 ? peopleAllCountLabel : (lifecycleCounts[stage] ?? 0).toLocaleString()) : view === "funds" ? String(fundRows.filter(FUND_TAB_FILTERS[index]).length) : view === "companies" ? String(companyRows.filter(COMPANY_TAB_FILTERS[index]).length) : config.count; return <button key={tab} className={active ? styles.selected : undefined} onClick={() => { if (view === "people") { setLifecycleStage(stage); setPeoplePage(1); } else if (view === "funds" || view === "companies") { setFundsTabIndex(index); setFundsPage(1); if (view === "companies") setSelectedCompanyIds([]); } }}>{tab}<span>{count}</span></button>; })}</div>
      <div className={styles.controlRow}><label className={styles.tableSearch}><Icon name="search" /><input value={query} onChange={(event) => { setQuery(event.target.value); if (view === "people") { setPeoplePage(1); setSelectedPersonIds([]); } else if (view === "funds") { setFundsPage(1); setSelectedFundIds([]); } else if (view === "companies") { setFundsPage(1); setSelectedCompanyIds([]); } }} placeholder={config.placeholder} /></label>
        {(view === "people" || view === "funds" || view === "companies") &&
          <Dropdown open={openMenu === "filter"} onToggle={() => toggleMenu("filter")} onDismiss={closeMenu} menuClassName={styles.columnMenu} label={<><Icon name={view === "companies" ? "layout" : "filter"} />{view === "companies" ? "Columns" : "Filter"} <b>{displayedColumns.length}/{config.columns.length}</b>{view === "people" && missingDatesOnly && <b>Unknown dates</b>}</>}>
              <MenuHeading>Visible columns</MenuHeading>
              {config.columns.map((column, index) => <label key={column}><input type="checkbox" checked={isColumnVisible(index)} disabled={index === PINNED_COLUMN_INDEX} onChange={() => toggleColumn(column)} />{column}{index === PINNED_COLUMN_INDEX && <small>Pinned</small>}</label>)}
              {view === "people" && <>
                <MenuHeading>Show only</MenuHeading>
                <label><input type="checkbox" checked={missingDatesOnly} onChange={(event) => { setMissingDatesOnly(event.target.checked); setPeoplePage(1); setSelectedPersonIds([]); }} />Unknown stage dates</label>
              </>}
            </Dropdown>}
        {view === "companies" &&
          <Dropdown open={openMenu === "company-filters"} onToggle={() => toggleMenu("company-filters")} onDismiss={closeMenu} menuClassName={styles.filterMenu} label={<><Icon name="filter" />Filter{activeCompanyFilterCount > 0 && <b>{activeCompanyFilterCount}</b>}</>}>
            <MenuHeading className={styles.filterHeading}>Filter operating companies</MenuHeading>
            <div className={styles.filterField}>
              <span>Search fund</span>
              <select aria-label="Filter by search fund" value={companyFilters.fund} onChange={(event) => changeCompanyFilters({ fund: event.target.value })}>
                <option value="">Any</option>
                <option value="none">Not acquired by a fund</option>
                {companyFundOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
            <div className={styles.filterField}>
              <span>Sector</span>
              <select aria-label="Filter by sector" value={companyFilters.sector} onChange={(event) => changeCompanyFilters({ sector: event.target.value })}>
                <option value="">Any</option>
                {companySectorOptions.map((sector) => <option key={sector} value={sector}>{sector}</option>)}
              </select>
            </div>
            <div className={styles.filterField}>
              <span>Operators</span>
              <select aria-label="Filter by operators" value={companyFilters.operators} onChange={(event) => changeCompanyFilters({ operators: event.target.value as CompanyFilters["operators"] })}>
                <option value="">Any</option>
                <option value="with">Has a current operator</option>
                <option value="without">No current operator</option>
              </select>
            </div>
            <div className={styles.filterField}>
              <span>Investor</span>
              <select aria-label="Filter by investor" value={companyFilters.investor} onChange={(event) => changeCompanyFilters({ investor: event.target.value })}>
                <option value="">Any</option>
                <option value="any">Has investors</option>
                <option value="none">No investors</option>
                {companyInvestorOptions.length > 0 && <optgroup label="Investor">{companyInvestorOptions.map((name) => <option key={name} value={name}>{name}</option>)}</optgroup>}
              </select>
            </div>
            <button type="button" className={styles.filterClear} disabled={activeCompanyFilterCount === 0} onClick={() => changeCompanyFilters(NO_COMPANY_FILTERS)}>Clear filters</button>
          </Dropdown>}
        {view === "people" && selectedPersonIds.length > 0 && <button type="button" className="danger-action" onClick={deleteSelected}>Delete {selectedPersonIds.length}</button>}{view === "funds" && selectedFundIds.length > 0 && <button type="button" className="danger-action" onClick={deleteSelectedFunds}>Delete {selectedFundIds.length}</button>}{view === "companies" && selectedCompanyIds.length > 0 && <div className={styles.selectionActions}><button type="button" className="light-action" onClick={() => setBulkSectorOpen(true)}>Set Sector</button><button type="button" className="light-action" onClick={() => setBulkExitOpen(true)}>Mark as Exited</button><button type="button" className="danger-action" onClick={deleteSelectedCompanies}>Delete {selectedCompanyIds.length}</button></div>}</div>
      {view === "people" && peopleError && <p className={form.formError}>{peopleError}</p>}{view === "funds" && fundsError && <p className={form.formError}>{fundsError}</p>}{view === "companies" && companiesError && <p className={form.formError}>{companiesError}</p>}<div className={cx(styles.dataCard, styles[view])}><div className={styles.tableScroll}><table><thead><tr><th className={styles.checkCol}>{view === "people" ? <input className={styles.tableCheckbox} type="checkbox" checked={peopleRecords.length > 0 && peopleRecords.every((person) => selectedPersonIds.includes(person.id))} onChange={toggleCurrentPage} aria-label="Select all people on this page" /> : view === "funds" ? <input className={styles.tableCheckbox} type="checkbox" checked={pageRows.length > 0 && pageRows.every((row) => row.id && selectedFundIds.includes(row.id))} onChange={toggleCurrentFundsPage} aria-label="Select all search funds on this page" /> : view === "companies" ? <input className={styles.tableCheckbox} type="checkbox" checked={pageRows.length > 0 && pageRows.every((row) => row.id && selectedCompanyIds.includes(row.id))} onChange={toggleCurrentCompaniesPage} aria-label="Select all operating companies on this page" /> : <span className={styles.checkbox} />}</th>{displayedColumns.map((column) => { const peopleSortKey = view === "people" ? PEOPLE_SORTABLE_COLUMNS[column] : undefined; const peopleActive = peopleSortKey ? peopleSort.startsWith(`${peopleSortKey}_`) : false; return <th key={column} data-col={view === "people" || view === "funds" ? columnSlug(column) : undefined}>{column}{view === "funds" && <button type="button" className={cx(styles.sortArrow, fundsSortColumn === column && styles.active)} onClick={() => toggleFundsSort(column)} aria-label={`Sort by ${column}`}>{fundsSortColumn === column ? (fundsSortDirection === "asc" ? "↑" : "↓") : "↕"}</button>}{view === "companies" && <button type="button" className={cx(styles.sortArrow, companiesSortColumn === column && styles.active)} onClick={() => toggleCompaniesSort(column)} aria-label={`Sort by ${column}`}>{companiesSortColumn === column ? (companiesSortDirection === "asc" ? "↑" : "↓") : "↕"}</button>}{peopleSortKey && <button type="button" className={cx(styles.sortArrow, peopleActive && styles.active)} onClick={() => togglePeopleSort(column)} aria-label={`Sort by ${column}`}>{peopleActive ? (peopleSort.endsWith("_asc") ? "↑" : "↓") : "↕"}</button>}</th>; })}{(view === "people" || view === "funds" || view === "companies") && <th className={styles.actionsCol}><span className="visually-hidden">Row actions</span></th>}</tr></thead><tbody>{pageRows.map((row) => <tr key={row.id ?? row.name}><td className={styles.checkCol}>{(view === "people" || view === "funds" || view === "companies") && row.id ? <input className={styles.tableCheckbox} type="checkbox" checked={(view === "people" ? selectedPersonIds : view === "funds" ? selectedFundIds : selectedCompanyIds).includes(row.id)} onChange={() => (view === "people" ? togglePerson(row.id!) : view === "funds" ? toggleFund(row.id!) : toggleCompany(row.id!))} aria-label={`Select ${row.name}`} /> : <span className={styles.checkbox} />}</td><td className={cx(styles.primaryCell, (view === "people" || view === "funds" || view === "companies") && row.id && styles.clickable)} onClick={() => { if (!row.id) return; if (view === "people") setOpenPersonId(row.id); else if (view === "funds") setOpenFundId(row.id); else if (view === "companies") setOpenCompanyId(row.id); }}><span className={styles.personAvatar} style={{ background: row.color }}>{row.initials ?? row.name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</span><strong title={row.name}>{row.name}</strong>{view !== "people" && <Icon name="chevronRight" size={14} />}{row.stage && <small>{row.stage}</small>}</td>{row.values.map((value, index) => { const column = config.columns[index + 1]; const peopleAccent = view === "people" && (column === "LinkedIn" || ((column === "Search Fund" || column === "Operating Co") && value !== "—")); const nonPeopleAccent = view !== "people" && (view === "companies" ? index <= 1 : index === 1 || index === 2); return isColumnVisible(index + 1) && <td key={`${row.id ?? row.name}-${index}`} data-col={view === "people" || view === "funds" ? columnSlug(column) : undefined} className={peopleAccent || nonPeopleAccent ? styles.accentCell : undefined}>{view === "people" && column === "LinkedIn" && row.id && peopleRecords?.find((person) => person.id === row.id)?.linkedin_url ? <a className="linkedin-link" href={peopleRecords.find((person) => person.id === row.id)?.linkedin_url ?? "#"} target="_blank" rel="noreferrer">↗ Profile</a> : view === "people" ? renderPeopleCell(row, value, column) : view === "funds" ? renderFundCell(value, column) : value.split("\n").map((line) => <span className={styles.cellLine} key={line}>{line}</span>)}</td>; })}{view === "people" && <td className={styles.actionsCell}>{row.id && <Dropdown variant="icon" label={<span className={styles.rowMenuDots}>···</span>} open={openRowMenuId === row.id} onToggle={() => setOpenRowMenuId((current) => current === row.id ? null : row.id!)} onDismiss={() => setOpenRowMenuId(null)} menuClassName={styles.rowActionsMenu}><button type="button" onClick={() => { setOpenRowMenuId(null); setStagePersonId(row.id!); }}>Update Stage</button><button type="button" onClick={() => { setOpenRowMenuId(null); setEditPersonId(row.id!); }}>Edit</button><MenuItem danger onClick={() => { setOpenRowMenuId(null); deleteOne(row.id!, row.name); }} aria-label={`Delete ${row.name}`}>Delete</MenuItem></Dropdown>}</td>}{view === "funds" && <td className={styles.actionsCell}>{row.id && <Dropdown variant="icon" label={<span className={styles.rowMenuDots}>···</span>} open={openRowMenuId === row.id} onToggle={() => setOpenRowMenuId((current) => current === row.id ? null : row.id!)} onDismiss={() => setOpenRowMenuId(null)} menuClassName={styles.rowActionsMenu}><button type="button" onClick={() => { setOpenRowMenuId(null); setFundModal({ fund: fundRecords.find((fund) => fund.organization_id === row.id) }); }}>Edit</button><MenuItem danger onClick={() => { setOpenRowMenuId(null); deleteOneFund(row.id!, row.name); }} aria-label={`Delete ${row.name}`}>Delete</MenuItem></Dropdown>}</td>}{view === "companies" && <td className={styles.actionsCell}>{row.id && <Dropdown variant="icon" label={<span className={styles.rowMenuDots}>···</span>} open={openRowMenuId === row.id} onToggle={() => setOpenRowMenuId((current) => current === row.id ? null : row.id!)} onDismiss={() => setOpenRowMenuId(null)} menuClassName={styles.rowActionsMenu}><button type="button" onClick={() => { setOpenRowMenuId(null); fetchOrganization(row.id!).then(setEditingCompanyOrg).catch((error) => showToast(error instanceof Error ? error.message : "Could not load this company.")); }}>Edit</button><MenuItem danger onClick={() => { setOpenRowMenuId(null); deleteOneCompany(row.id!, row.name); }} aria-label={`Delete ${row.name}`}>Delete</MenuItem></Dropdown>}</td>}</tr>)}</tbody></table></div><footer className={styles.dataFooter}><span>Showing <b>{pageRows.length ? (footerPage - 1) * footerPageSize + 1 : 0}–{(footerPage - 1) * footerPageSize + pageRows.length}</b> of {footerTotal} {config.title.toLowerCase()}</span><label className={styles.perPage}>Per page: <select value={footerPageSize} onChange={(event) => changePageSize(Number(event.target.value))}>{PEOPLE_PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}</select></label><div className={styles.pager}><button disabled={footerPage === 1} onClick={() => goToPage(Math.max(1, footerPage - 1))}>‹</button>{Array.from({ length: footerPageCount }, (_, index) => index + 1).map((page) => <button key={page} className={page === footerPage ? styles.current : undefined} onClick={() => goToPage(page)}>{page}</button>)}<button disabled={!footerHasNext} onClick={() => goToPage(footerPage + 1)}>›</button></div></footer></div>
    </>}</section>
    {bulkExitOpen && <ExitCompanyModal companyIds={selectedCompanyIds} subtitle={`${selectedCompanyIds.length} selected ${selectedCompanyIds.length === 1 ? "company" : "companies"}`} operatorCount={selectedCompanyIds.length === 1 ? (companyRecords.find((company) => company.organization_id === selectedCompanyIds[0])?.operators.length ?? null) : null} boardSeatCount={null} onClose={() => setBulkExitOpen(false)} onExited={() => { refreshCompanies(); setSelectedCompanyIds([]); showToast("Marked as exited."); }} />}
    {bulkSectorOpen && <SetSectorModal companyIds={selectedCompanyIds} onClose={() => setBulkSectorOpen(false)} onSaved={(count) => { refreshCompanies(); setSelectedCompanyIds([]); showToast(`Sector updated on ${count} ${count === 1 ? "company" : "companies"}.`); }} />}
    {addCompanyOpen && <AddOperatingCompanyModal funds={fundRecords} onClose={() => setAddCompanyOpen(false)} onCreated={() => { refreshCompanies(); refreshSearchFunds(); }} />}
    {pendingDelete && <ConfirmDialog error={deleteError} onCancel={() => setPendingDelete(null)} onConfirm={confirmDelete}>{pendingDelete.message}</ConfirmDialog>}
    {stagePerson && <LifecycleModal person={stagePerson} onClose={() => setStagePersonId(null)} onChanged={(person) => { applyStageChange(person); showToast("Stage updated."); }} />}
    {fundModal && <SearchFundModal key={fundModal.fund?.organization_id ?? "new"} fund={fundModal.fund} existingFunds={fundRecords} onClose={() => setFundModal(null)} onSave={saveSearchFund} onFundChanged={refreshSearchFunds} onViewExisting={(organizationId) => { setFundModal(null); setView("funds"); setOpenFundId(organizationId); }} />}
    {addPersonOpen && <AddPersonModal onClose={() => setAddPersonOpen(false)} onCreated={(person) => addPerson(person)} />}
    {editPerson && <EditPersonModal key={editPerson.id} person={editPerson} onClose={() => setEditPersonId(null)} onSaved={(person) => { replacePerson(person); showToast("Person updated."); }} />}
    {editingCompanyOrg && <EditOperatingCompanyModal key={editingCompanyOrg.id} company={editingCompanyOrg} onClose={() => setEditingCompanyOrg(null)} onSaved={() => { setEditingCompanyOrg(null); refreshCompanies(); showToast("Operating company updated."); }} />}
  </main>;
}
