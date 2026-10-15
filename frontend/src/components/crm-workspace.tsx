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
import { CompanyFilterMenu } from "@/components/company-filter-menu";
import {
  COMPANY_TAB_FILTERS,
  CompanyFilters,
  FUND_TAB_FILTERS,
  MenuName,
  NO_COMPANY_FILTERS,
  PEOPLE_SORTABLE_COLUMNS,
  PEOPLE_TAB_STAGES,
  PEOPLE_TAB_COLUMNS,
  PINNED_COLUMN_INDEX,
  Row,
  View,
  companyRow,
  compareCompanyRows,
  compareFundRows,
  configs,
  fundRow,
  personRow,
} from "@/components/crm-workspace-model";
import Dropdown, { MenuHeading, MenuItem } from "@/components/dropdown";
import LifecycleModal from "@/components/lifecycle-modal";
import SearchFundModal from "@/components/search-fund-modal";
import SearchFundDetail from "@/components/search-fund-detail";
import { showToast, ToastHost } from "@/components/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon } from "@/components/workspace-icon";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { ColumnSort, renderFundCell, renderPeopleCell, renderPlainCell, TablePager, WorkspaceTable } from "@/components/workspace-table";
import { WorkspaceTopbar } from "@/components/workspace-topbar";
import form from "@/components/ui/form.module.css";
import { useOperatingCompanies } from "@/features/operating-companies/use-operating-companies";
import { fetchOrganization, OrganizationRecord } from "@/features/organizations/api";
import { PEOPLE_PAGE_SIZE, usePeople } from "@/features/people/use-people";
import { fetchPerson, fetchTeamMembers, PeopleSort } from "@/features/people/api";
import { PersonRecord, TeamMember } from "@/features/people/types";
import { useSearchFunds } from "@/features/search-funds/use-search-funds";
import { SearchFundRecord } from "@/features/search-funds/types";
import { useActingTeamMember, useOperatingCompanyColumnPreference, usePeopleColumnPreference, useSearchFundColumnPreference } from "@/features/people/view-preferences";
import { useWorkspaceName } from "@/features/workspace/workspace-context";
import { withFirmName } from "@/features/workspace/labels";
import { cx } from "@/lib/cx";

import styles from "./crm-workspace.module.css";



export default function CrmWorkspace() {
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [teamMembersLoaded, setTeamMembersLoaded] = useState(false);
  const [actingTeamMemberId, setActingTeamMemberId] = useActingTeamMember();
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
  const peopleRows: Row[] = peopleRecords.map((person) => personRow(person, searchFundsByOrgId));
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
    const matched = (view === "people" ? peopleRows : view === "funds" ? fundRows : companyRows).filter((row) => {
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
  const selectedIds = view === "people" ? selectedPersonIds : view === "funds" ? selectedFundIds : selectedCompanyIds;
  const pageIds = view === "people" ? peopleRecords.map((person) => person.id) : pageRows.flatMap((row) => (row.id ? [row.id] : []));
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
  const selectAllLabel = view === "people" ? "Select all people on this page" : view === "funds" ? "Select all search funds on this page" : "Select all operating companies on this page";

  function openRow(id: string) {
    if (view === "people") setOpenPersonId(id);
    else if (view === "funds") setOpenFundId(id);
    else setOpenCompanyId(id);
  }
  function toggleRow(id: string) {
    if (view === "people") togglePerson(id);
    else if (view === "funds") toggleFund(id);
    else toggleCompany(id);
  }
  function toggleAllOnPage() {
    if (view === "people") toggleCurrentPage();
    else if (view === "funds") toggleCurrentFundsPage();
    else toggleCurrentCompaniesPage();
  }
  function sortFor(column: string): ColumnSort | null {
    if (view === "people") {
      const key = PEOPLE_SORTABLE_COLUMNS[column];
      if (!key) return null;
      const active = peopleSort.startsWith(`${key}_`);
      return { active, arrow: active ? (peopleSort.endsWith("_asc") ? "↑" : "↓") : "↕" };
    }
    const [sortColumn, direction] = view === "funds" ? [fundsSortColumn, fundsSortDirection] : [companiesSortColumn, companiesSortDirection];
    const active = sortColumn === column;
    return { active, arrow: active ? (direction === "asc" ? "↑" : "↓") : "↕" };
  }
  function sortBy(column: string) {
    if (view === "people") togglePeopleSort(column);
    else if (view === "funds") toggleFundsSort(column);
    else toggleCompaniesSort(column);
  }
  function renderCell(row: Row, value: string, column: string): ReactNode {
    if (view === "people") {
      const linkedinUrl = column === "LinkedIn" && row.id ? peopleRecords.find((person) => person.id === row.id)?.linkedin_url : null;
      if (linkedinUrl) return <a className="linkedin-link" href={linkedinUrl} target="_blank" rel="noreferrer">↗ Profile</a>;
      return renderPeopleCell(row, value, column);
    }
    return view === "funds" ? renderFundCell(value, column) : renderPlainCell(value);
  }
  function renderRowActions(row: Row, close: () => void): ReactNode {
    const id = row.id!;
    const remove = (
      <MenuItem
        danger
        aria-label={`Delete ${row.name}`}
        onClick={() => {
          close();
          if (view === "people") deleteOne(id, row.name);
          else if (view === "funds") deleteOneFund(id, row.name);
          else deleteOneCompany(id, row.name);
        }}
      >
        Delete
      </MenuItem>
    );
    if (view === "people") {
      return <>
        <button type="button" onClick={() => { close(); setStagePersonId(id); }}>Update Stage</button>
        <button type="button" onClick={() => { close(); setEditPersonId(id); }}>Edit</button>
        {remove}
      </>;
    }
    if (view === "funds") {
      return <>
        <button type="button" onClick={() => { close(); setFundModal({ fund: fundRecords.find((fund) => fund.organization_id === id) }); }}>Edit</button>
        {remove}
      </>;
    }
    return <>
      <button type="button" onClick={() => { close(); editCompany(id); }}>Edit</button>
      {remove}
    </>;
  }
  function editCompany(organizationId: string) {
    fetchOrganization(organizationId)
      .then(setEditingCompanyOrg)
      .catch((error) => showToast(error instanceof Error ? error.message : "Could not load this company."));
  }
  function selectView(next: View) {
    setView(next);
    setOpenPersonId(null);
    setOpenFundId(null);
    setOpenCompanyId(null);
    setFundsTabIndex(0);
    setFundsPage(1);
  }
  function selectTab(index: number) {
    if (view === "people") {
      setLifecycleStage(PEOPLE_TAB_STAGES[index]);
      setPeoplePage(1);
    } else {
      setFundsTabIndex(index);
      setFundsPage(1);
      if (view === "companies") setSelectedCompanyIds([]);
    }
  }
  function tabCount(index: number): string {
    if (view === "people") return index === 0 ? peopleAllCountLabel : (lifecycleCounts[PEOPLE_TAB_STAGES[index]] ?? 0).toLocaleString();
    if (view === "funds") return String(fundRows.filter(FUND_TAB_FILTERS[index]).length);
    return String(companyRows.filter(COMPANY_TAB_FILTERS[index]).length);
  }
  function tabIsActive(index: number): boolean {
    return view === "people" ? lifecycleStage === PEOPLE_TAB_STAGES[index] : index === fundsTabIndex;
  }
  function changeSearch(value: string) {
    setQuery(value);
    if (view === "people") { setPeoplePage(1); setSelectedPersonIds([]); }
    else if (view === "funds") { setFundsPage(1); setSelectedFundIds([]); }
    else { setFundsPage(1); setSelectedCompanyIds([]); }
  }
  const recordCount = view === "people" ? peopleCountLabel : view === "funds" ? fundRecords.length.toLocaleString() : companyRecords.length.toLocaleString();
  const viewError = view === "people" ? peopleError : view === "funds" ? fundsError : companiesError;
  const addAction = () => (view === "people" ? setAddPersonOpen(true) : view === "funds" ? setFundModal({}) : setAddCompanyOpen(true));

  return <main className={styles.app}>
    <ToastHost />
    {teamMembersLoaded && !actingTeamMember && <ActingMemberPrompt teamMembers={teamMembers} onChoose={setActingTeamMemberId} />}
    <WorkspaceTopbar workspaceName={workspaceName} teamMembers={teamMembers} actingTeamMember={actingTeamMember} onChooseMember={setActingTeamMemberId} />
    <WorkspaceSidebar items={navigation} view={view} collapsed={sidebarCollapsed} onToggleCollapsed={() => setSidebarCollapsed((collapsed) => !collapsed)} onSelect={selectView} />
    <section className={cx(styles.content, sidebarCollapsed && styles.sidebarCollapsed)}>
      {openPerson ? (
        <PersonDetail
          person={openPerson}
          searchFunds={fundRecords}
          onBack={() => setOpenPersonId(null)}
          onEdit={(personId) => setEditPersonId(personId)}
          onRecordLifecycleEvent={(personId) => setStagePersonId(personId)}
          onDelete={(personId) => deleteOne(personId, `${openPerson.first_name} ${openPerson.last_name}`)}
          onOpenSearchFund={(organizationId) => { setView("funds"); setOpenFundId(organizationId); }}
          onPersonChanged={replacePerson}
        />
      ) : openFund ? (
        <SearchFundDetail
          fund={openFund}
          onBack={() => setOpenFundId(null)}
          onEdit={() => setFundModal({ fund: openFund })}
          onDelete={() => deleteOneFund(openFund.organization_id, openFund.name)}
          onOpenPerson={(personId) => { setView("people"); setOpenFundId(null); setOpenPersonId(personId); }}
          onOpenCompany={(organizationId) => { setView("companies"); setOpenFundId(null); setOpenCompanyId(organizationId); }}
          onFundChanged={refreshSearchFunds}
          teamMembers={teamMembers}
        />
      ) : openCompany ? (
        <OperatingCompanyDetail
          company={openCompany}
          onBack={() => setOpenCompanyId(null)}
          onEdit={() => editCompany(openCompany.organization_id)}
          onDelete={() => deleteOneCompany(openCompany.organization_id, openCompany.name)}
          onOpenPerson={(personId) => { setView("people"); setOpenCompanyId(null); setOpenPersonId(personId); }}
          onOpenSearchFund={(organizationId) => { setView("funds"); setOpenCompanyId(null); setOpenFundId(organizationId); }}
          onCompanyChanged={refreshCompanies}
          teamMembers={teamMembers}
        />
      ) : <>
        <div className={styles.contentHead}>
          <div>
            <div className={styles.titleLine}>
              <h1>{config.title}</h1>
              <span className={styles.recordBadge}>{recordCount} records</span>
              {view === "funds" && <span className={styles.liveBadge}><i />Live Pipeline</span>}
            </div>
            <p>{config.description}</p>
          </div>
          <div className={styles.headActions}>
            <button className="dark-action" onClick={addAction}><Icon name="plus" /> {config.action}</button>
          </div>
        </div>
        <div className={styles.tabsBand}>
          {config.tabs.map((tab, index) => (
            <button key={tab} className={tabIsActive(index) ? styles.selected : undefined} onClick={() => selectTab(index)}>{tab}<span>{tabCount(index)}</span></button>
          ))}
        </div>
        <div className={styles.controlRow}>
          <label className={styles.tableSearch}><Icon name="search" /><input value={query} onChange={(event) => changeSearch(event.target.value)} placeholder={config.placeholder} /></label>
          <Dropdown
            open={openMenu === "filter"}
            onToggle={() => toggleMenu("filter")}
            onDismiss={closeMenu}
            menuClassName={styles.columnMenu}
            label={<><Icon name={view === "companies" ? "layout" : "filter"} />{view === "companies" ? "Columns" : "Filter"} <b>{displayedColumns.length}/{config.columns.length}</b>{view === "people" && missingDatesOnly && <b>Unknown dates</b>}</>}
          >
            <MenuHeading>Visible columns</MenuHeading>
            {config.columns.map((column, index) => (
              <label key={column}>
                <input type="checkbox" checked={isColumnVisible(index)} disabled={index === PINNED_COLUMN_INDEX} onChange={() => toggleColumn(column)} />
                {column}
                {index === PINNED_COLUMN_INDEX && <small>Pinned</small>}
              </label>
            ))}
            {view === "people" && <>
              <MenuHeading>Show only</MenuHeading>
              <label><input type="checkbox" checked={missingDatesOnly} onChange={(event) => { setMissingDatesOnly(event.target.checked); setPeoplePage(1); setSelectedPersonIds([]); }} />Unknown stage dates</label>
            </>}
          </Dropdown>
          {view === "companies" && (
            <CompanyFilterMenu
              filters={companyFilters}
              activeCount={activeCompanyFilterCount}
              fundOptions={companyFundOptions}
              sectorOptions={companySectorOptions}
              investorOptions={companyInvestorOptions}
              open={openMenu === "company-filters"}
              onToggle={() => toggleMenu("company-filters")}
              onDismiss={closeMenu}
              onChange={changeCompanyFilters}
            />
          )}
          {view === "companies" && selectedCompanyIds.length > 0 ? (
            <div className={styles.selectionActions}>
              <button type="button" className="light-action" onClick={() => setBulkSectorOpen(true)}>Set Sector</button>
              <button type="button" className="light-action" onClick={() => setBulkExitOpen(true)}>Mark as Exited</button>
              <button type="button" className="danger-action" onClick={deleteSelectedCompanies}>Delete {selectedCompanyIds.length}</button>
            </div>
          ) : view !== "companies" && selectedIds.length > 0 && (
            <button type="button" className="danger-action" onClick={view === "people" ? deleteSelected : deleteSelectedFunds}>Delete {selectedIds.length}</button>
          )}
        </div>
        {viewError && <p className={form.formError}>{viewError}</p>}
        <div className={cx(styles.dataCard, styles[view])}>
          <WorkspaceTable
            view={view}
            columns={config.columns}
            isColumnVisible={isColumnVisible}
            rows={pageRows}
            selectedIds={selectedIds}
            allSelected={allOnPageSelected}
            selectAllLabel={selectAllLabel}
            onToggleAll={toggleAllOnPage}
            onToggleRow={toggleRow}
            onOpenRow={openRow}
            sortFor={sortFor}
            onSort={sortBy}
            renderCell={renderCell}
            rowActions={renderRowActions}
          />
          <TablePager
            page={footerPage}
            pageSize={footerPageSize}
            pageCount={footerPageCount}
            hasNext={footerHasNext}
            shownCount={pageRows.length}
            total={footerTotal}
            noun={config.title.toLowerCase()}
            onPage={goToPage}
            onPageSize={changePageSize}
          />
        </div>
      </>}
    </section>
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
