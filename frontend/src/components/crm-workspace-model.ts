import { OperatingCompanyRecord } from "@/features/operating-companies/types";
import { LIFECYCLE_STAGES } from "@/features/people/lifecycle";
import { LifecyclePeriod, PersonRecord } from "@/features/people/types";
import { COMMITMENT_STATUS_LABELS, FUND_PHASE_LABEL, fundStatus, SEARCH_TYPE_LABELS, SearchFundRecord } from "@/features/search-funds/types";

export type View = "people" | "funds" | "companies";
export type MenuName = "filter" | "company-filters";

export type Row = { id?: string; name: string; values: string[]; color: string; initials?: string; stage?: string; backedByHomeFirm?: boolean; searchText?: string; sortKeys?: Record<string, string> };
export type PageConfig = { title: string; description: string; tabs: string[]; columns: string[]; placeholder: string; action: string };

export const configs: Record<View, PageConfig> = {
  people: { title: "People", description: "Searchers, operators, prospects, and ETA ecosystem talent", tabs: ["All", "Prospects", "Searchers", "Operators", "Exited Operators"], columns: ["Name", "Email", "LinkedIn", "ETA Stage", "Country", "Lead(s)", "Last Contact", "Prospect Score", "Lead Source", "Search Fund", "Fund Stage", "Launch Date", "Operating Co", "Sector", "Acquisition Date"], placeholder: "Search by name, MBA school, search fund, firm...", action: "Add Person" },
  funds: { title: "Search Funds", description: "Traditional, self-funded, accelerator & alternative search vehicles across North America & Europe", tabs: ["All", "Searching", "Acquired", "Concluded", "GAP Search Funds", "{firm} Invested"], columns: ["Search fund name", "Searcher(s)", "Status", "Search fund type", "Launch date", "GAP search fund", "Partnered search", "Commitment status", "Investors", "Operating Companies"], placeholder: "Search search fund name, searchers, location, investors...", action: "Add Search Fund" },
  companies: { title: "Operating Companies", description: "Portfolio & target companies acquired via Entrepreneurship Through Acquisition (ETA).", tabs: ["All", "Active", "{firm} Backed", "Exited"], columns: ["Company name", "Search fund", "Operator(s)", "Acquired on", "Investors", "Board members", "Sector", "Headquarters", "Website"], placeholder: "Search operating companies, sectors, operators...", action: "Add Company" },
};

/** One predicate per Operating Companies tab, in the same order as `configs.companies.tabs`. */
export const COMPANY_TAB_FILTERS: ((row: Row) => boolean)[] = [
  () => true,
  (row) => row.stage === "active",
  (row) => Boolean(row.backedByHomeFirm),
  (row) => row.stage === "exited",
];

/** Columns backed by a plain, directly-sortable Person field. Roles/LinkedIn/Search Fund/Operating Co
 * are derived from related tables and aren't included since the API has no simple column to sort by. */
export const PEOPLE_SORTABLE_COLUMNS: Record<string, string> = {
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
export const PEOPLE_TAB_STAGES = ["", "prospect", "searcher", "operator", "exited_operator"] as const;

export const PEOPLE_TAB_COLUMNS: Record<string, string[]> = {
  "": ["Name", "Email", "LinkedIn", "ETA Stage", "Country", "Lead(s)", "Last Contact", "Search Fund", "Operating Co"],
  prospect: ["Name", "Email", "Country", "Prospect Score", "Lead Source", "Lead(s)", "Last Contact"],
  searcher: ["Name", "Email", "Search Fund", "Fund Stage", "Launch Date", "Country", "Lead(s)", "Last Contact"],
  operator: ["Name", "Operating Co", "Search Fund", "Sector", "Acquisition Date", "Lead(s)", "Last Contact"],
  exited_operator: ["Name", "Operating Co", "Search Fund", "Sector", "Acquisition Date", "Lead(s)", "Last Contact"],
};
/** One predicate per Search Funds tab, in the same order as `configs.funds.tabs`. */
export const FUND_TAB_FILTERS: ((row: Row) => boolean)[] = [
  () => true,
  (row) => row.values[1] === "Searching",
  (row) => row.values[1] === "Acquired",
  (row) => row.values[1] === "Concluded",
  (row) => row.values[4] === "Yes",
  (row) => row.backedByHomeFirm === true,
];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Search fund rows only carry a "Mon YYYY" launch date string; turn it into a sortable timestamp. */
export function fundLaunchDate(row: Row): number {
  const [month, year] = row.values[3]?.split(" ") ?? [];
  const monthIndex = MONTHS.indexOf(month);
  return monthIndex === -1 ? 0 : new Date(Number(year), monthIndex).getTime();
}
/** Text shown for `column` on a search fund row, so any column can be sorted generically. */
export function fundColumnValue(row: Row, column: string): string {
  const index = configs.funds.columns.indexOf(column);
  return index <= 0 ? row.name : row.values[index - 1] ?? "";
}
/** "—" sorts lowest; otherwise the plain count shown in the cell. */
export function fundCountValue(row: Row, column: string): number {
  const value = fundColumnValue(row, column);
  return value === "—" ? -1 : Number(value);
}
export const FUND_COUNT_COLUMNS = new Set(["Investors", "Operating Companies"]);
export function compareFundRows(a: Row, b: Row, column: string, direction: "asc" | "desc"): number {
  const result =
    column === "Launch date" ? fundLaunchDate(a) - fundLaunchDate(b)
    : FUND_COUNT_COLUMNS.has(column) ? fundCountValue(a, column) - fundCountValue(b, column)
    : fundColumnValue(a, column).localeCompare(fundColumnValue(b, column));
  return direction === "asc" ? result : -result;
}
/** Stable hook for per-column CSS, so hiding a column cannot shift styling onto its neighbour. */
export const columnSlug = (column: string) => column.toLowerCase().replace(/[^a-z0-9]+/g, "-");
/** The primary column identifies the row, so it stays visible and cannot be toggled off. Same position (0) in both the people and search fund column lists. */
export const PINNED_COLUMN_INDEX = 0;
/** ETA Lifecycle Stage cells only carry the display text ("exited operator"), so map it back to a pill tone. */
export function stageTone(display: string): string {
  if (display.startsWith("exited")) return "exited";
  if (display === "searcher" || display === "operator" || display === "investor") return display;
  return "prospect";
}
export const titleCase = (value: string) => value.replace(/\b\w/g, (letter) => letter.toUpperCase());
/** The person's most recent period in any of `stages`, e.g. their current (or most recent) searcher period. */
export function latestPeriod(person: PersonRecord, stages: string[]): LifecyclePeriod | undefined {
  return person.lifecycle.findLast((period) => stages.includes(period.stage));
}
/** Compact "Mon D, YYYY" for a table cell; reuses `MONTHS` already defined for fund launch dates. */
export function shortDateLabel(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}
/** Column order must match `configs.people.columns.slice(1)` (Name is pinned separately). */
export function personRow(person: PersonRecord, searchFundsByOrgId: Map<string, SearchFundRecord>): Row {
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

export function fundLaunchLabel(date: string | null): string {
  if (!date) return "—";
  const [year, month] = date.split("-");
  return `${MONTHS[Number(month) - 1] ?? ""} ${year}`.trim();
}

/** Column order: Searcher(s), Status, Type, Launch date, GAP, Partnered search, Commitment status, Investors, Operating Companies. */
export function fundRow(fund: SearchFundRecord, index: number): Row {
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
export function companyRow(company: OperatingCompanyRecord, index: number): Row {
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

export const COMPANY_COUNT_COLUMNS = new Set(["Investors", "Board members"]);
/** What a company row sorts by for `column`; null for an empty cell. */
export function companySortKey(row: Row, column: string): string | number | null {
  const explicit = row.sortKeys?.[column];
  if (explicit !== undefined) return explicit || null;
  const index = configs.companies.columns.indexOf(column);
  const value = index <= 0 ? row.name : row.values[index - 1] ?? "";
  if (value === "—" || value === "") return null;
  return COMPANY_COUNT_COLUMNS.has(column) ? Number(value) : value.toLowerCase();
}
/** Empty cells sort last whichever way the column is ordered, so gaps never crowd the top. */
export function compareCompanyRows(a: Row, b: Row, column: string, direction: "asc" | "desc"): number {
  const keyA = companySortKey(a, column);
  const keyB = companySortKey(b, column);
  if (keyA === null && keyB === null) return a.name.localeCompare(b.name);
  if (keyA === null) return 1;
  if (keyB === null) return -1;
  const result = typeof keyA === "number" && typeof keyB === "number" ? keyA - keyB : String(keyA).localeCompare(String(keyB));
  return (direction === "asc" ? result : -result) || a.name.localeCompare(b.name);
}

export type CompanyFilters = { fund: string; sector: string; operators: "" | "with" | "without"; investor: string };
/** `fund` is "" for any, "none" for companies no fund has acquired, otherwise a fund's organization id. */
export const NO_COMPANY_FILTERS: CompanyFilters = { fund: "", sector: "", operators: "", investor: "" };

export type DeleteKind = "people" | "funds" | "companies";

const DELETE_NOUNS: Record<DeleteKind, [string, string]> = {
  people: ["person", "people"],
  funds: ["search fund", "search funds"],
  companies: ["operating company", "operating companies"],
};

export function bulkDeleteMessage(kind: DeleteKind, count: number): string {
  const [one, many] = DELETE_NOUNS[kind];
  const note = kind === "funds" ? " Their operating companies are kept but unlinked." : "";
  return `Delete ${count} ${count === 1 ? one : many}?${note} This cannot be undone.`;
}

export function deleteOneMessage(name: string, note = ""): string {
  return `Delete ${name}? ${note}This cannot be undone.`;
}

/** What happens to a search fund's operating companies when it is deleted, or "" when it has none. */
export function fundCompaniesNote(companyNames: string[]): string {
  if (!companyNames.length) return "";
  return `${companyNames.join(", ")} ${companyNames.length === 1 ? "is" : "are"} kept but unlinked from this fund. `;
}
