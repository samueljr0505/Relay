"use client";

import { useMemo, useState } from "react";

import AddOperatingCompanyModal from "@/components/add-operating-company-modal";
import AddPersonModal from "@/components/add-person-modal";
import EditOperatingCompanyModal from "@/components/edit-operating-company-modal";
import EditPersonModal from "@/components/edit-person-modal";
import ActingMemberPrompt from "@/components/acting-member-prompt";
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
import { useIdSelection } from "@/lib/use-id-selection";
import { useClientPaging } from "@/components/use-client-paging";
import { useOpenRecords } from "@/components/use-open-records";
import { BulkAction, BulkActionModals } from "@/components/bulk-action-modals";
import { usePeopleView } from "@/components/use-people-view";
import { renderWorkspaceCell, renderWorkspaceRowActions } from "@/components/workspace-row-parts";
import { CompanySelectionBar } from "@/components/company-selection-bar";
import { useColumnSort } from "@/components/use-column-sort";
import { useColumnVisibility } from "@/components/use-column-visibility";
import { useCompanyFilterOptions } from "@/components/use-company-filter-options";
import { useDeleteFlow } from "@/components/use-delete-flow";
import Dropdown, { MenuHeading } from "@/components/dropdown";
import LifecycleModal from "@/components/lifecycle-modal";
import SearchFundModal from "@/components/search-fund-modal";
import SearchFundDetail from "@/components/search-fund-detail";
import { showToast, ToastHost } from "@/components/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon } from "@/components/workspace-icon";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { ColumnSort, TablePager, WorkspaceTable } from "@/components/workspace-table";
import { WorkspaceTopbar } from "@/components/workspace-topbar";
import form from "@/components/ui/form.module.css";
import { useOperatingCompanies } from "@/features/operating-companies/use-operating-companies";
import { fetchOrganization, OrganizationRecord } from "@/features/organizations/api";
import { useSearchFunds } from "@/features/search-funds/use-search-funds";
import { SearchFundRecord } from "@/features/search-funds/types";
import { useTeamMembers } from "@/features/people/use-team-members";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { useWorkspaceName } from "@/features/workspace/workspace-context";
import { withFirmName } from "@/features/workspace/labels";
import { cx } from "@/lib/cx";

import styles from "./crm-workspace.module.css";



export default function CrmWorkspace() {
  const { teamMembers } = useTeamMembers();
  const [actingTeamMemberId, setActingTeamMemberId] = useActingTeamMember();
  const actingTeamMember = teamMembers.find((member) => member.id === actingTeamMemberId) ?? null;

  const [view, setView] = useState<View>("people");
  const [query, setQuery] = useState("");
  const [editPersonId, setEditPersonId] = useState<string | null>(null);
  const [fundsTabIndex, setFundsTabIndex] = useState(0);
  const fundsSort = useColumnSort("Launch date", "desc", "Launch date");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const people = useIdSelection();
  const funds = useIdSelection();
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [stagePersonId, setStagePersonId] = useState<string | null>(null);
  const [fundModal, setFundModal] = useState<{ fund?: SearchFundRecord } | null>(null);
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null);
  const workspaceName = useWorkspaceName();
  const config = useMemo(() => {
    const base = configs[view];
    return { ...base, tabs: base.tabs.map((tab) => withFirmName(tab, workspaceName)) };
  }, [view, workspaceName]);
  const peopleView = usePeopleView(query);
  const { records: peopleRecords, add: addPerson, remove: removePeople, replace: replacePerson, applyStageChange, refresh: refreshPeople } = peopleView;
  const { items: fundRecords, error: fundsError, save: saveSearchFund, remove: removeSearchFunds, refresh: refreshSearchFunds } = useSearchFunds();
  const fundRows = useMemo(() => fundRecords.map(fundRow), [fundRecords]);
  const { items: companyRecords, loaded: companiesLoaded, error: companiesError, remove: removeCompanies, refresh: refreshCompanies } = useOperatingCompanies();
  const companyRows = useMemo(() => companyRecords.map(companyRow), [companyRecords]);
  const { openPersonId, setOpenPersonId, openPersonFallback, openFundId, setOpenFundId, openCompanyId, setOpenCompanyId, closeAll: closeOpenRecords } = useOpenRecords({ setView, peopleRecords, companiesLoaded, companyRecords });
  const companiesSort = useColumnSort("Company name", "asc", "Acquired on");
  const [companyFilters, setCompanyFilters] = useState<CompanyFilters>(NO_COMPANY_FILTERS);
  const { fundOptions: companyFundOptions, sectorOptions: companySectorOptions, investorOptions: companyInvestorOptions, matchingIds: companyFilterMatches, activeCount: activeCompanyFilterCount } = useCompanyFilterOptions(companyRecords, companyFilters);
  const companies = useIdSelection();
  const [addCompanyOpen, setAddCompanyOpen] = useState(false);
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);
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
  const { pendingDelete, deleteError, cancelDelete, confirmDelete, deleteSelected, deleteOnePerson, deleteOneFund, deleteOneCompany } = useDeleteFlow({
    selections: { people, funds, companies },
    remove: { people: removePeople, funds: removeSearchFunds, companies: removeCompanies },
    fundRecords,
    onDeleted: (kind, ids) => {
      const closeIfDeleted = (current: string | null) => (current && ids.includes(current) ? null : current);
      if (kind === "funds") setOpenFundId(closeIfDeleted);
      else if (kind === "companies") setOpenCompanyId(closeIfDeleted);
      else setOpenPersonId(closeIfDeleted);
    },
  });

  const filteredRows = useMemo(() => {
    const matched = (view === "people" ? peopleRows : view === "funds" ? fundRows : companyRows).filter((row) => {
      if (view === "people") return true;
      if (view === "funds" && !FUND_TAB_FILTERS[fundsTabIndex](row)) return false;
      if (view === "companies" && !COMPANY_TAB_FILTERS[fundsTabIndex](row)) return false;
      if (view === "companies" && !companyFilterMatches.has(row.id ?? "")) return false;
      return `${row.name} ${row.values.join(" ")} ${row.searchText ?? ""}`.toLowerCase().includes(query.toLowerCase());
    });
    if (view === "companies") return [...matched].sort((a, b) => compareCompanyRows(a, b, companiesSort.column, companiesSort.direction));
    if (view !== "funds") return matched;
    return [...matched].sort((a, b) => compareFundRows(a, b, fundsSort.column, fundsSort.direction));
  }, [peopleRows, fundRows, companyRows, companyFilterMatches, query, view, fundsTabIndex, fundsSort.column, fundsSort.direction, companiesSort.column, companiesSort.direction]);
  const navigation = [{ view: "people" as const, label: "People", icon: "users" as const }, { view: "funds" as const, label: "Search Funds", icon: "clock" as const }, { view: "companies" as const, label: "Operating Companies", icon: "building" as const }];
  // Funds are loaded in full and filtered in the browser, so they page over the filtered list.
  const clientPaging = useClientPaging(filteredRows.length);
  const pageRows = (view === "funds" || view === "companies") ? clientPaging.slice(filteredRows) : filteredRows;
  const footerPage = view === "people" ? peopleView.page : clientPaging.page;
  const footerPageSize = view === "people" ? peopleView.pageSize : clientPaging.pageSize;
  const footerPageCount = view === "people" ? peopleView.pageCount : clientPaging.pageCount;
  const footerHasNext = view === "people" ? peopleView.hasNext : clientPaging.hasNext;
  const footerTotal = view === "people" ? peopleView.total.toLocaleString() : filteredRows.length.toLocaleString();
  function goToPage(page: number) { if (view === "people") peopleView.setPage(page); else clientPaging.setPage(page); }
  function changePageSize(size: number) { if (view === "people") peopleView.changePageSize(size); else clientPaging.setPageSize(size); }
  const { isColumnVisible, toggleColumn, displayedColumns } = useColumnVisibility(view, config.columns, peopleView.lifecycleStage);
  function toggleMenu(menu: MenuName) { setOpenMenu((current) => current === menu ? null : menu); }
  function closeMenu() { setOpenMenu(null); }
  function changeCompanyFilters(next: Partial<CompanyFilters>) { setCompanyFilters((current) => ({ ...current, ...next })); clientPaging.setPage(1); companies.clear(); }
  const selectedExitedCount = companies.ids.filter((id) => companyRecords.find((company) => company.organization_id === id)?.status === "exited").length;
  const selectedIds = view === "people" ? people.ids : view === "funds" ? funds.ids : companies.ids;
  const pageIds = view === "people" ? peopleRecords.map((person) => person.id) : pageRows.flatMap((row) => (row.id ? [row.id] : []));
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
  const selectAllLabel = view === "people" ? "Select all people on this page" : view === "funds" ? "Select all search funds on this page" : "Select all operating companies on this page";

  function openRow(id: string) {
    if (view === "people") setOpenPersonId(id);
    else if (view === "funds") setOpenFundId(id);
    else setOpenCompanyId(id);
  }
  const selection = view === "people" ? people : view === "funds" ? funds : companies;
  function toggleRow(id: string) {
    selection.toggle(id);
  }
  function toggleAllOnPage() {
    selection.togglePage(pageIds);
  }
  function sortFor(column: string): ColumnSort | null {
    if (view === "people") {
      const key = PEOPLE_SORTABLE_COLUMNS[column];
      if (!key) return null;
      const active = peopleView.sort.startsWith(`${key}_`);
      return { active, arrow: active ? (peopleView.sort.endsWith("_asc") ? "↑" : "↓") : "↕" };
    }
    const [sortColumn, direction] = view === "funds" ? [fundsSort.column, fundsSort.direction] : [companiesSort.column, companiesSort.direction];
    const active = sortColumn === column;
    return { active, arrow: active ? (direction === "asc" ? "↑" : "↓") : "↕" };
  }
  function sortBy(column: string) {
    if (view === "people") peopleView.toggleSort(column);
    else if (view === "funds") fundsSort.toggle(column);
    else companiesSort.toggle(column);
  }
  function renderCell(row: Row, value: string, column: string) {
    const linkedinUrl = view === "people" && column === "LinkedIn" && row.id ? peopleRecords.find((person) => person.id === row.id)?.linkedin_url : null;
    return renderWorkspaceCell(view, row, value, column, linkedinUrl);
  }
  function renderRowActions(row: Row, close: () => void) {
    return renderWorkspaceRowActions({
      view,
      row,
      close,
      onUpdateStage: setStagePersonId,
      onEdit: (id) => {
        if (view === "people") setEditPersonId(id);
        else if (view === "funds") setFundModal({ fund: fundRecords.find((fund) => fund.organization_id === id) });
        else editCompany(id);
      },
      onDelete: (id, name) => {
        if (view === "people") deleteOnePerson(id, name);
        else if (view === "funds") deleteOneFund(id, name);
        else deleteOneCompany(id, name);
      },
    });
  }
  function editCompany(organizationId: string) {
    fetchOrganization(organizationId)
      .then(setEditingCompanyOrg)
      .catch((error) => showToast(error instanceof Error ? error.message : "Could not load this company."));
  }
  function selectView(next: View) {
    setView(next);
    closeOpenRecords();
    setFundsTabIndex(0);
    clientPaging.setPage(1);
  }
  function selectTab(index: number) {
    if (view === "people") {
      peopleView.selectTab(index);
    } else {
      setFundsTabIndex(index);
      clientPaging.setPage(1);
      if (view === "companies") companies.clear();
    }
  }
  function tabCount(index: number): string {
    if (view === "people") return peopleView.tabCount(index);
    if (view === "funds") return String(fundRows.filter(FUND_TAB_FILTERS[index]).length);
    return String(companyRows.filter(COMPANY_TAB_FILTERS[index]).length);
  }
  function tabIsActive(index: number): boolean {
    return view === "people" ? peopleView.lifecycleStage === PEOPLE_TAB_STAGES[index] : index === fundsTabIndex;
  }
  function changeSearch(value: string) {
    setQuery(value);
    if (view === "people") { peopleView.setPage(1); people.clear(); }
    else if (view === "funds") { clientPaging.setPage(1); funds.clear(); }
    else { clientPaging.setPage(1); companies.clear(); }
  }
  const recordCount = view === "people" ? peopleView.total.toLocaleString() : view === "funds" ? fundRecords.length.toLocaleString() : companyRecords.length.toLocaleString();
  const viewError = view === "people" ? peopleView.error : view === "funds" ? fundsError : companiesError;
  const addAction = () => (view === "people" ? setAddPersonOpen(true) : view === "funds" ? setFundModal({}) : setAddCompanyOpen(true));

  return <main className={styles.app}>
    <ToastHost />
    {teamMembers.length > 0 && !actingTeamMember && <ActingMemberPrompt teamMembers={teamMembers} onChoose={setActingTeamMemberId} />}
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
          onDelete={(personId) => deleteOnePerson(personId, `${openPerson.first_name} ${openPerson.last_name}`)}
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
            label={<><Icon name={view === "companies" ? "layout" : "filter"} />{view === "companies" ? "Columns" : "Filter"} <b>{displayedColumns.length}/{config.columns.length}</b>{view === "people" && peopleView.missingDatesOnly && <b>Unknown dates</b>}</>}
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
              <label><input type="checkbox" checked={peopleView.missingDatesOnly} onChange={(event) => { peopleView.changeMissingDatesOnly(event.target.checked); people.clear(); }} />Unknown stage dates</label>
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
          {view === "companies" && companies.ids.length > 0 ? (
            <CompanySelectionBar
              selectedCount={companies.ids.length}
              exitedCount={selectedExitedCount}
              onSetSector={() => setBulkAction("sector")}
              onExit={() => setBulkAction("exit")}
              onReactivate={() => setBulkAction("reactivate")}
              onDelete={() => deleteSelected("companies")}
            />
          ) : view !== "companies" && selectedIds.length > 0 && (
            <div className={styles.selectionActions}>
              {view === "people" && <>
                <button type="button" className="light-action" onClick={() => setBulkAction("add-leads")}>Add Lead(s)</button>
                <button type="button" className="light-action" onClick={() => setBulkAction("set-lead-source")}>Set Lead Source</button>
              </>}
              <button type="button" className="danger-action" onClick={() => deleteSelected(view === "people" ? "people" : "funds")}>Delete {selectedIds.length}</button>
            </div>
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
    <BulkActionModals action={bulkAction} onClose={() => setBulkAction(null)} companies={companies} people={people} companyRecords={companyRecords} actorId={actingTeamMemberId} refreshCompanies={refreshCompanies} refreshPeople={refreshPeople} />
    {addCompanyOpen && <AddOperatingCompanyModal funds={fundRecords} onClose={() => setAddCompanyOpen(false)} onCreated={() => { refreshCompanies(); refreshSearchFunds(); }} />}
    {pendingDelete && <ConfirmDialog error={deleteError} onCancel={cancelDelete} onConfirm={confirmDelete}>{pendingDelete.message}</ConfirmDialog>}
    {stagePerson && <LifecycleModal person={stagePerson} onClose={() => setStagePersonId(null)} onChanged={(person) => { applyStageChange(person); showToast("Stage updated."); }} />}
    {fundModal && <SearchFundModal key={fundModal.fund?.organization_id ?? "new"} fund={fundModal.fund} existingFunds={fundRecords} onClose={() => setFundModal(null)} onSave={saveSearchFund} onFundChanged={refreshSearchFunds} onViewExisting={(organizationId) => { setFundModal(null); setView("funds"); setOpenFundId(organizationId); }} />}
    {addPersonOpen && <AddPersonModal onClose={() => setAddPersonOpen(false)} onCreated={(person) => addPerson(person)} />}
    {editPerson && <EditPersonModal key={editPerson.id} person={editPerson} onClose={() => setEditPersonId(null)} onSaved={(person) => { replacePerson(person); showToast("Person updated."); }} />}
    {editingCompanyOrg && <EditOperatingCompanyModal key={editingCompanyOrg.id} company={editingCompanyOrg} onClose={() => setEditingCompanyOrg(null)} onSaved={() => { setEditingCompanyOrg(null); refreshCompanies(); showToast("Operating company updated."); }} />}
  </main>;
}
