"use client";

import { useEffect, useState } from "react";

import AddInvestorModal from "@/components/add-investor-modal";
import AddOpportunityModal from "@/components/add-opportunity-modal";
import AddPersonModal from "@/components/add-person-modal";
import AddPortfolioCompanyModal from "@/components/add-portfolio-company-modal";
import AddSearcherModal from "@/components/add-searcher-modal";
import ConcludeSearchModal from "@/components/conclude-search-modal";
import Dropdown from "@/components/dropdown";
import EditOperatingCompanyModal from "@/components/edit-operating-company-modal";
import EditPersonModal from "@/components/edit-person-modal";
import LifecycleModal from "@/components/lifecycle-modal";
import LogInteractionModal from "@/components/log-interaction-modal";
import OwnershipModal from "@/components/ownership-modal";
import { showToast } from "@/components/toast";
import { deleteInvestment, fetchInvestments } from "@/features/investments/api";
import { InvestmentRecord } from "@/features/investments/types";
import { deleteOpportunity, fetchOpportunities } from "@/features/opportunities/api";
import { OPPORTUNITY_SOURCE_LABELS, OPPORTUNITY_STAGE_LABELS, OpportunityRecord } from "@/features/opportunities/types";
import { fetchOrganization, OrganizationRecord } from "@/features/organizations/api";
import { deleteOwnership, fetchOwnership } from "@/features/ownership/api";
import { OwnershipRecord } from "@/features/ownership/types";
import { deleteInteraction, fetchOrganizationInteractions, fetchPerson } from "@/features/people/api";
import { Interaction, InteractionType, PersonRecord, TeamMember } from "@/features/people/types";
import {
  COMMITMENT_STATUS_LABELS,
  FUND_PHASE_LABEL,
  FUND_STATUS_TONE,
  PortfolioCompany,
  SEARCH_TYPE_LABELS,
  SearchFundRecord,
  SearchPhase,
  fundStatus,
} from "@/features/search-funds/types";

const INTERACTION_ICON: Record<InteractionType, string> = {
  email: "mail",
  call: "call",
  meeting: "groups",
  note: "note",
  other: "chat_bubble",
};
const titleCase = (value: string) => value.replace(/\b\w/g, (letter) => letter.toUpperCase());
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "recently";
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function Sym({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (
    <span className={`icon-sym ${className ?? ""}`} style={{ fontSize: size }}>
      {name}
    </span>
  );
}

/** Short, non-sequential display code — a label only, not a claim of a real external record id. */
function recordCode(id: string) {
  return `SF-${id.replace(/-/g, "").slice(-4).toUpperCase()}`;
}

/** Longer-than-two-letter abbreviations that must stay uppercase ("Austin, TX, USA", not "Usa"). */
const COUNTRY_CODES = new Set(["USA", "UAE", "UK"]);

/** "AUSTIN, TX" -> "Austin, TX" — defensive formatting for data saved before this was normalized
 * on write. Short (<=2 letter) words are treated as abbreviations and kept uppercase. */
function titleCaseLocation(value: string): string {
  return value.replace(/[A-Za-z]+/g, (word) => (word.length <= 2 || COUNTRY_CODES.has(word.toUpperCase()) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()));
}

function formatMonthYear(iso: string | null): string | null {
  if (!iso) return null;
  // A bare "YYYY-MM-DD" (no time) parses as UTC midnight, which can land on the previous day in
  // timezones behind UTC. Read the y/m/d directly so the calendar date never shifts.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = dateOnly ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) : new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

/** Whole months between two dates, e.g. for "21 months to acquisition". Null if either is missing/invalid. */
function monthsBetween(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return Math.max(0, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()));
}

/** Decimal fields come back from the API as strings (e.g. "2000000.00") to preserve precision. */
function formatMoney(value: string | null): string | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `$${parsed.toLocaleString()}` : null;
}

function formatRange(min: string | null, max: string | null): string | null {
  const minLabel = formatMoney(min);
  const maxLabel = formatMoney(max);
  if (minLabel && maxLabel) return `${minLabel} – ${maxLabel}`;
  if (minLabel) return `${minLabel}+`;
  if (maxLabel) return `Up to ${maxLabel}`;
  return null;
}

function StatusPill({ phase }: { phase: SearchPhase }) {
  const status = fundStatus(phase);
  return (
    <span className={`stage-pill ${FUND_STATUS_TONE[status]}`}>
      <i />
      {status}
    </span>
  );
}

type PhaseStatus = "completed" | "active" | "planned";
const TABS = ["Overview", "Pipeline", "Search Capital & Investors", "Activity"] as const;
type Tab = (typeof TABS)[number];
const CLOSED_OPPORTUNITY_STAGES = new Set(["closed", "passed"]);

export default function SearchFundDetail({
  fund,
  onBack,
  onEdit,
  onDelete,
  onOpenPerson,
  onOpenCompany,
  onFundChanged,
  teamMembers,
}: {
  fund: SearchFundRecord;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenPerson: (personId: string) => void;
  onOpenCompany: (organizationId: string) => void;
  /** Refreshes the fund list after a searcher is added, so `fund.searchers` picks it up. */
  onFundChanged: () => void;
  teamMembers: TeamMember[];
}) {
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [concludeModalOpen, setConcludeModalOpen] = useState(false);
  const [addSearcherOpen, setAddSearcherOpen] = useState(false);
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [addPortfolioOpen, setAddPortfolioOpen] = useState(false);
  const [ownership, setOwnership] = useState<OwnershipRecord[]>([]);
  const [ownershipModalCompany, setOwnershipModalCompany] = useState<PortfolioCompany | null>(null);
  const [pendingDeleteOwnership, setPendingDeleteOwnership] = useState<OwnershipRecord | null>(null);
  const [deleteOwnershipError, setDeleteOwnershipError] = useState("");
  const [openOwnershipMenuId, setOpenOwnershipMenuId] = useState<string | null>(null);
  const [editingCompany, setEditingCompany] = useState<OrganizationRecord | null>(null);
  const [editingSearcher, setEditingSearcher] = useState<PersonRecord | null>(null);
  const [lifecycleSearcher, setLifecycleSearcher] = useState<PersonRecord | null>(null);
  const [openSearcherMenuId, setOpenSearcherMenuId] = useState<string | null>(null);
  const [investments, setInvestments] = useState<InvestmentRecord[]>([]);
  const [investmentsLoaded, setInvestmentsLoaded] = useState(false);
  const [investorModal, setInvestorModal] = useState(false);
  const [editingInvestment, setEditingInvestment] = useState<InvestmentRecord | null>(null);
  const [pendingDeleteInvestment, setPendingDeleteInvestment] = useState<InvestmentRecord | null>(null);
  const [deleteInvestmentError, setDeleteInvestmentError] = useState("");
  const [openInvestmentMenuId, setOpenInvestmentMenuId] = useState<string | null>(null);
  const [opportunities, setOpportunities] = useState<OpportunityRecord[]>([]);
  const [opportunitiesLoaded, setOpportunitiesLoaded] = useState(false);
  const [opportunityModal, setOpportunityModal] = useState(false);
  const [editingOpportunity, setEditingOpportunity] = useState<OpportunityRecord | null>(null);
  const [pendingDeleteOpportunity, setPendingDeleteOpportunity] = useState<OpportunityRecord | null>(null);
  const [deleteOpportunityError, setDeleteOpportunityError] = useState("");
  const [openOpportunityMenuId, setOpenOpportunityMenuId] = useState<string | null>(null);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [interactionsLoaded, setInteractionsLoaded] = useState(false);
  const [interactionModal, setInteractionModal] = useState(false);
  const [editingInteraction, setEditingInteraction] = useState<Interaction | null>(null);
  const [pendingDeleteInteraction, setPendingDeleteInteraction] = useState<Interaction | null>(null);
  const [deleteInteractionError, setDeleteInteractionError] = useState("");
  const [openInteractionMenuId, setOpenInteractionMenuId] = useState<string | null>(null);

  function refreshInteractions() {
    return fetchOrganizationInteractions(fund.organization_id)
      .then((items) => setInteractions(items))
      .catch(() => undefined);
  }

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the fund changes, before that fund's own fetch resolves
    setInteractionsLoaded(false);
    fetchOrganizationInteractions(fund.organization_id)
      .then((items) => { if (!cancelled) setInteractions(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setInteractionsLoaded(true); });
    return () => { cancelled = true; };
  }, [fund.organization_id]);

  useEffect(() => {
    let cancelled = false;
    fetchOwnership(fund.organization_id)
      .then((items) => { if (!cancelled) setOwnership(items); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [fund.organization_id]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the fund changes, before that fund's own fetch resolves
    setInvestmentsLoaded(false);
    fetchInvestments(fund.organization_id)
      .then((items) => { if (!cancelled) setInvestments(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setInvestmentsLoaded(true); });
    return () => { cancelled = true; };
  }, [fund.organization_id]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the fund changes, before that fund's own fetch resolves
    setOpportunitiesLoaded(false);
    fetchOpportunities(fund.organization_id)
      .then((items) => { if (!cancelled) setOpportunities(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setOpportunitiesLoaded(true); });
    return () => { cancelled = true; };
  }, [fund.organization_id]);

  async function confirmDeleteOpportunity() {
    if (!pendingDeleteOpportunity) return;
    setDeleteOpportunityError("");
    try {
      await deleteOpportunity(pendingDeleteOpportunity.id);
      setOpportunities((current) => current.filter((item) => item.id !== pendingDeleteOpportunity.id));
      setPendingDeleteOpportunity(null);
      showToast("Opportunity deleted.");
    } catch (error) {
      setDeleteOpportunityError(error instanceof Error ? error.message : "Could not delete this opportunity.");
    }
  }

  function currentStakeFor(companyOrganizationId: string): OwnershipRecord | undefined {
    return ownership.find((record) => record.owned_organization_id === companyOrganizationId && !record.effective_to);
  }

  async function confirmDeleteOwnership() {
    if (!pendingDeleteOwnership) return;
    setDeleteOwnershipError("");
    try {
      await deleteOwnership(pendingDeleteOwnership.id);
      setOwnership((current) => current.filter((item) => item.id !== pendingDeleteOwnership.id));
      setPendingDeleteOwnership(null);
      showToast("Ownership stake deleted.");
    } catch (error) {
      setDeleteOwnershipError(error instanceof Error ? error.message : "Could not delete this stake.");
    }
  }

  async function openEditCompany(organizationId: string) {
    setOpenOwnershipMenuId(null);
    try {
      setEditingCompany(await fetchOrganization(organizationId));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not load this company.");
    }
  }

  async function openEditSearcher(personId: string) {
    setOpenSearcherMenuId(null);
    try {
      setEditingSearcher(await fetchPerson(personId));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not load this person.");
    }
  }

  async function openSearcherLifecycle(personId: string) {
    setOpenSearcherMenuId(null);
    try {
      setLifecycleSearcher(await fetchPerson(personId));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not load this person.");
    }
  }

  async function confirmDeleteInvestment() {
    if (!pendingDeleteInvestment) return;
    setDeleteInvestmentError("");
    try {
      await deleteInvestment(pendingDeleteInvestment.id);
      setInvestments((current) => current.filter((item) => item.id !== pendingDeleteInvestment.id));
      setPendingDeleteInvestment(null);
      onFundChanged();
      showToast("Investment deleted.");
    } catch (error) {
      setDeleteInvestmentError(error instanceof Error ? error.message : "Could not delete this investment.");
    }
  }

  async function confirmDeleteInteraction() {
    if (!pendingDeleteInteraction) return;
    setDeleteInteractionError("");
    try {
      await deleteInteraction(pendingDeleteInteraction.id);
      setInteractions((current) => current.filter((item) => item.id !== pendingDeleteInteraction.id));
      setPendingDeleteInteraction(null);
      showToast("Interaction deleted.");
    } catch (error) {
      setDeleteInteractionError(error instanceof Error ? error.message : "Could not delete this entry.");
    }
  }

  const status = fundStatus(fund.phase);
  const partnered = fund.searchers.length > 1;
  const duration = monthsBetween(fund.search_start_date, fund.search_end_date);
  const revenueRange = formatRange(fund.target_revenue_min, fund.target_revenue_max);
  const ebitdaRange = formatRange(fund.target_ebitda_min, fund.target_ebitda_max);


  // How far along the fund is: Searcher(s) -> Search Fund -> Operating Company/Concluded. The
  // fund itself is "current" for as long as it's genuinely still searching — that's a fact about
  // `fund.phase`, not about whether a launch date or a searcher happens to be on file yet. Missing
  // data (no launch date) and a missing relationship (no searcher) are shown as gaps, never as if
  // the stage itself hadn't started. Concluding a search is a distinct outcome from acquiring a
  // company — a fund with no operating company can still be Concluded, and that must not be drawn
  // as an unstarted "Operating Company" stage.
  const hasSearchers = fund.searchers.length > 0;
  const hasOperatingCompany = fund.portfolio_companies.length > 0;
  const isSearching = status === "Searching";
  const launchLabel = formatMonthYear(fund.search_start_date);
  const firstAcquiredOn = fund.portfolio_companies.map((company) => company.acquired_on).filter((value): value is string => Boolean(value)).sort()[0] ?? null;
  const finalStage = hasOperatingCompany
    ? {
        key: "operating-company",
        label: fund.portfolio_companies.length > 1 ? "Operating Companies" : "Operating Company",
        status: (status === "Acquired" ? "active" : "completed") as PhaseStatus,
        // The companies' own acquisition dates are the source of truth, so this always agrees with
        // each company's page; unknown dates stay blank rather than being guessed.
        date: formatMonthYear(firstAcquiredOn),
        notReachedLabel: "Not yet acquired",
        // Rendered as clickable company links directly in the stage JSX instead of plain text.
        meta: [],
      }
    : status === "Concluded"
      ? {
          key: "concluded",
          label: "Concluded",
          status: "completed" as PhaseStatus,
          date: formatMonthYear(fund.search_end_date),
          notReachedLabel: "Not yet acquired",
          meta: [],
        }
      : {
          key: "operating-company",
          label: "Operating Company",
          status: "planned" as PhaseStatus,
          date: null,
          notReachedLabel: "Not yet acquired",
          meta: [],
        };
  const stages: { key: string; label: string; status: PhaseStatus; date: string | null; notReachedLabel: string; meta: string[] }[] = [
    {
      key: "searcher",
      label: "Searcher(s)",
      status: hasSearchers ? "completed" : "planned",
      date: null,
      notReachedLabel: "Not yet linked",
      meta: hasSearchers ? [fund.searchers.map((searcher) => searcher.name).join(" & "), partnered ? "Partnered Search" : "Solo Searcher"] : [],
    },
    {
      key: "fund",
      label: "Search Fund",
      // Once the fund has moved on (Acquired/Concluded), this stage is simply done — a missing
      // launch date is a gap in the record, not a reason to make a completed stage look stalled.
      status: isSearching ? "active" : "completed",
      date: isSearching ? FUND_PHASE_LABEL[fund.phase] : (launchLabel ?? "Completed"),
      notReachedLabel: "Not launched",
      meta: [
        // Skip this once the launch date is already the headline above (completed + known) —
        // otherwise it's the only place the launch date (or its absence) shows at all.
        ...(isSearching || !launchLabel ? [launchLabel ? `Launched ${launchLabel}` : "Launch date not on file"] : []),
        ...(fund.search_type ? [SEARCH_TYPE_LABELS[fund.search_type]] : []),
      ],
    },
    finalStage,
  ];

  return (
    <div className="fund-detail">
      <div className="pd-topbar">
        <div className="pd-topbar-left">
          <a onClick={onBack} style={{ alignItems: "center", color: "var(--purple)", cursor: "pointer", display: "inline-flex", gap: 4 }}>
            <Sym name="explore" size={14} /> Search Funds
          </a>
          <span className="text-outline-variant">/</span>
          <b style={{ color: "var(--ink)", fontWeight: 600 }}>{fund.name}</b>
          <span className="breadcrumb-code">{recordCode(fund.organization_id)}</span>
        </div>
      </div>

      <div className="detail-header">
        <div className="detail-title-row">
          <h1>{fund.name}</h1>
          <span className="detail-pill">Search Fund</span>
          <StatusPill phase={fund.phase} />
        </div>
        <div className="detail-meta-row detail-meta-row-primary">
          {[
            fund.searchers.length ? fund.searchers.map((searcher) => searcher.name).join(" & ") : null,
            fund.search_type ? SEARCH_TYPE_LABELS[fund.search_type] : null,
            formatMonthYear(fund.search_start_date) ? `Launched ${formatMonthYear(fund.search_start_date)}` : null,
            fund.headquarters_display ? titleCaseLocation(fund.headquarters_display) : null,
          ]
            .filter(Boolean)
            .join(" · ") || "No details on file yet"}
        </div>
        <div className="detail-actions">
          <button type="button" className="light-action" onClick={() => setInteractionModal(true)}>
            <Sym name="phone_in_talk" size={15} /> Log Interaction
          </button>
          <button type="button" className="dark-action" onClick={onEdit}>
            <Sym name="edit" size={15} /> Edit
          </button>
          <Dropdown
            label={<Sym name="more_horiz" size={16} />}
            open={moreMenuOpen}
            onToggle={() => setMoreMenuOpen((current) => !current)}
            onDismiss={() => setMoreMenuOpen(false)}
            menuClassName="detail-more-menu"
          >
            {status === "Searching" && (
              <button type="button" onClick={() => { setMoreMenuOpen(false); setConcludeModalOpen(true); }}>
                <Sym name="flag" size={15} /> Conclude Search
              </button>
            )}
            <button type="button" className="danger-item" onClick={() => { setMoreMenuOpen(false); onDelete(); }}>
              <Sym name="delete" size={15} /> Delete Search Fund
            </button>
          </Dropdown>
        </div>
        <div className="detail-tabs">
          {TABS.map((tab) => (
            <button type="button" key={tab} className={activeTab === tab ? "selected" : ""} onClick={() => setActiveTab(tab)}>
              {tab}
              {tab === "Activity" && <span>{interactions.length}</span>}
              {tab === "Search Capital & Investors" && <span>{fund.investor_count}</span>}
              {tab === "Pipeline" && <span>{opportunities.length}</span>}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "Overview" && (
        <>
          <div className="lifecycle-card">
            <div className="lifecycle-head" style={{ justifyContent: "space-between" }}>
              <div style={{ alignItems: "center", display: "flex", gap: 8 }}>
                <Sym name="route" size={17} className="lifecycle-icon" />
                <span className="detail-card-label">Acquisition Provenance &amp; Lifecycle</span>
              </div>
              <div className="lifecycle-legend">
                <span><i className="completed" /> Completed</span>
                <span><i className="active" /> Active</span>
                <span><i className="future" /> Future</span>
              </div>
            </div>
            <div className="eta-timeline cols-3">
              {stages.map((item, index) => (
                <div key={item.key} className={`eta-stage ${item.status}`}>
                  <div className="eta-stage-node">
                    <span className="eta-dot" />
                    {index < stages.length - 1 && <span className="eta-connector" />}
                  </div>
                  <div className="eta-stage-label">
                    {item.label}
                    {item.status === "active" && <span className="eta-current-tag">Current</span>}
                  </div>
                  <div className="eta-stage-date">{item.date ?? (item.status === "planned" ? item.notReachedLabel : "—")}</div>
                  {item.key === "operating-company" && hasOperatingCompany ? (
                    <div className="eta-stage-meta">
                      {fund.portfolio_companies.map((company, companyIndex) => (
                        <span key={company.organization_id}>
                          {companyIndex > 0 && " · "}
                          <button type="button" className="relationship-card-title" style={{ fontSize: "inherit", fontWeight: "inherit" }} onClick={() => onOpenCompany(company.organization_id)}>
                            {company.name}
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    item.meta.length > 0 && <div className="eta-stage-meta">{item.meta.join(" · ")}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="summary-card-grid two">
            <div className="detail-card">
              <div className="detail-card-head">
                <Sym name="folder" size={18} className="lifecycle-icon" />
                <h3>Search Fund Dossier</h3>
                <span className="dossier-label" style={{ marginLeft: "auto" }}>{recordCode(fund.organization_id)}</span>
              </div>
              <div className="dossier-rows" style={{ gridTemplateColumns: "1fr" }}>
                <div className="dossier-row"><span className="dossier-row-label">Website</span><span className="dossier-row-value">{fund.website ? <a className="linkedin-link" href={fund.website} target="_blank" rel="noreferrer">{fund.website.replace(/^https?:\/\//, "")}</a> : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Fund Status</span><span className="dossier-row-value"><StatusPill phase={fund.phase} /></span></div>
                <div className="dossier-row"><span className="dossier-row-label">Search Fund Type</span><span className="dossier-row-value">{fund.search_type ? SEARCH_TYPE_LABELS[fund.search_type] : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Launch Date</span><span className="dossier-row-value">{formatMonthYear(fund.search_start_date) ?? "Not on file"}</span></div>
                {duration !== null && <div className="dossier-row"><span className="dossier-row-label">Search Duration</span><span className="dossier-row-value">{duration} {duration === 1 ? "month" : "months"} to acquisition</span></div>}
                <div className="dossier-row"><span className="dossier-row-label">GAP Search Fund</span><span className="dossier-row-value">{fund.gap_search_fund ? "Yes" : "No"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Partnered Search</span><span className="dossier-row-value">{fund.searchers.length ? (partnered ? "Yes" : "No") : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Commitment Status</span><span className="dossier-row-value">{fund.commitment_status ? COMMITMENT_STATUS_LABELS[fund.commitment_status] : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Headquarters</span><span className="dossier-row-value">{fund.headquarters_display ? titleCaseLocation(fund.headquarters_display) : "Not on file"}</span></div>
              </div>
            </div>

            <div className="detail-card">
              <div className="detail-card-head">
                <Sym name="target" size={18} className="lifecycle-icon" />
                <h3>Acquisition Criteria</h3>
              </div>
              <div className="dossier-rows" style={{ gridTemplateColumns: "1fr" }}>
                <div className="dossier-row"><span className="dossier-row-label">Target Industries</span><span className="dossier-row-value">{fund.target_industries?.length ? fund.target_industries.join(", ") : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Target Geographies</span><span className="dossier-row-value">{fund.target_geographies?.length ? fund.target_geographies.join(", ") : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Target Revenue</span><span className="dossier-row-value">{revenueRange ?? "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Target EBITDA</span><span className="dossier-row-value">{ebitdaRange ?? "Not on file"}</span></div>
              </div>
            </div>
          </div>

          {(fund.searchers.length > 0 || fund.portfolio_companies.length > 0) ? (
            <div className="relationship-groups">
              {fund.searchers.length > 0 && (
                <div className="relationship-group">
                  <div style={{ alignItems: "center", display: "flex", justifyContent: "space-between" }}>
                    <span className="dossier-label">Searcher(s)</span>
                    <button type="button" className="link-button" onClick={() => setAddSearcherOpen(true)}>+ Add Searcher</button>
                  </div>
                  <div className="summary-card-grid two">
                    {fund.searchers.map((searcher) => (
                      <div className="relationship-card" key={searcher.person_id}>
                        <div className="relationship-card-head">
                          <button type="button" className="relationship-card-title" onClick={() => onOpenPerson(searcher.person_id)}>
                            {searcher.name} <Sym name="arrow_forward" size={13} />
                          </button>
                          <span style={{ alignItems: "center", display: "inline-flex", gap: 6 }}>
                            <span className="relationship-card-type">{partnered ? "Partnered Searcher" : "Solo Principal"}</span>
                            <Dropdown
                              label={<Sym name="more_horiz" size={14} />}
                              open={openSearcherMenuId === searcher.person_id}
                              onToggle={() => setOpenSearcherMenuId((current) => current === searcher.person_id ? null : searcher.person_id)}
                              onDismiss={() => setOpenSearcherMenuId(null)}
                              menuClassName="activity-row-menu"
                            >
                              <button type="button" onClick={() => openEditSearcher(searcher.person_id)}><Sym name="edit" size={14} /> Edit Person</button>
                              <button type="button" onClick={() => openSearcherLifecycle(searcher.person_id)}><Sym name="timeline" size={14} /> Update Stage</button>
                            </Dropdown>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="relationship-group">
                <div style={{ alignItems: "center", display: "flex", justifyContent: "space-between" }}>
                  <span className="dossier-label">{fund.portfolio_companies.length > 1 ? "Operating Companies" : "Operating Company"}</span>
                  <button type="button" className="link-button" onClick={() => setAddPortfolioOpen(true)}>+ Add Portfolio Company</button>
                </div>
                {fund.portfolio_companies.length > 0 ? (
                  <div className="summary-card-grid two">
                    {fund.portfolio_companies.map((company) => {
                      const stake = currentStakeFor(company.organization_id);
                      return (
                        <div className="relationship-card" key={company.organization_id}>
                          <div className="relationship-card-head">
                            <button type="button" className="relationship-card-title" onClick={() => onOpenCompany(company.organization_id)}>
                              {company.name}
                            </button>
                            <span style={{ alignItems: "center", display: "inline-flex", gap: 6 }}>
                              <span className="relationship-card-type">Operating Company</span>
                              <Dropdown
                                label={<Sym name="more_horiz" size={14} />}
                                open={openOwnershipMenuId === company.organization_id}
                                onToggle={() => setOpenOwnershipMenuId((current) => current === company.organization_id ? null : company.organization_id)}
                                onDismiss={() => setOpenOwnershipMenuId(null)}
                                menuClassName="activity-row-menu"
                              >
                                <button type="button" onClick={() => openEditCompany(company.organization_id)}>
                                  <Sym name="edit" size={14} /> Edit Company
                                </button>
                                <button type="button" onClick={() => { setOpenOwnershipMenuId(null); setOwnershipModalCompany(company); }}>
                                  <Sym name="pie_chart" size={14} /> {stake ? "Edit Ownership" : "Record Ownership"}
                                </button>
                                {stake && (
                                  <button type="button" className="danger-item" onClick={() => { setOpenOwnershipMenuId(null); setPendingDeleteOwnership(stake); }}>
                                    <Sym name="delete" size={14} /> Delete Ownership
                                  </button>
                                )}
                              </Dropdown>
                            </span>
                          </div>
                          <div className="dossier-rows" style={{ gridTemplateColumns: "1fr" }}>
                            <div className="dossier-row"><span className="dossier-row-label">Acquired On</span><span className="dossier-row-value">{formatMonthYear(company.acquired_on) ?? "Not on file"}</span></div>
                            <div className="dossier-row"><span className="dossier-row-label">Sector</span><span className="dossier-row-value">{company.industry ?? "Not on file"}</span></div>
                            <div className="dossier-row"><span className="dossier-row-label">Ownership</span><span className="dossier-row-value">{company.ownership_percentage ? `${Number(company.ownership_percentage)}%` : "Not on file"}</span></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="footer-note">No operating companies yet.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="detail-card">
              <div className="detail-empty-state">
                <p className="detail-empty-title">No relationships yet</p>
                <p className="detail-empty-body">Add a searcher already in the CRM, or record an acquisition, to see them here.</p>
                <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
                  <button type="button" className="dark-action" onClick={() => setAddSearcherOpen(true)}><Sym name="person_add" size={15} /> Add Searcher</button>
                  <button type="button" className="light-action" onClick={() => setAddPortfolioOpen(true)}><Sym name="apartment" size={15} /> Add Portfolio Company</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {activeTab === "Pipeline" && (
        <div className="detail-card">
          {!opportunitiesLoaded ? null : opportunities.length ? (
            <>
              <div className="investor-stats">
                <div className="investor-stat">
                  <span className="investor-stat-label">Total Targets</span>
                  <span className="investor-stat-value">{opportunities.length}</span>
                </div>
                <div className="investor-stat">
                  <span className="investor-stat-label">Active</span>
                  <span className="investor-stat-value">{opportunities.filter((item) => !CLOSED_OPPORTUNITY_STAGES.has(item.stage)).length}</span>
                </div>
                <div className="investor-stat">
                  <span className="investor-stat-label">Closed</span>
                  <span className="investor-stat-value">{opportunities.filter((item) => item.stage === "closed").length}</span>
                </div>
              </div>
              <div style={{ alignItems: "center", display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                <span className="dossier-label">Target Companies</span>
                <button type="button" className="link-button" onClick={() => setOpportunityModal(true)}>+ Add Opportunity</button>
              </div>
              <table className="investor-table">
                <thead>
                  <tr>
                    <th>Target Company</th>
                    <th>Stage</th>
                    <th>Source</th>
                    <th>Owner</th>
                    <th>Purchase Price</th>
                    <th>Target Close</th>
                    <th className="actions-col"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {opportunities.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.target_company_name}</strong></td>
                      <td>{OPPORTUNITY_STAGE_LABELS[item.stage]}</td>
                      <td>{OPPORTUNITY_SOURCE_LABELS[item.source]}</td>
                      <td>{item.owner_person_name ?? "Unassigned"}</td>
                      <td>{formatMoney(item.purchase_price) ?? "Not on file"}</td>
                      <td>{formatMonthYear(item.target_close_date) ?? "Not on file"}</td>
                      <td className="actions-col">
                        <Dropdown label={<Sym name="more_horiz" size={14} />} open={openOpportunityMenuId === item.id} onToggle={() => setOpenOpportunityMenuId((current) => current === item.id ? null : item.id)} onDismiss={() => setOpenOpportunityMenuId(null)} menuClassName="activity-row-menu">
                          <button type="button" onClick={() => { setOpenOpportunityMenuId(null); setEditingOpportunity(item); }}><Sym name="edit" size={14} /> Edit</button>
                          <button type="button" className="danger-item" onClick={() => { setOpenOpportunityMenuId(null); setPendingDeleteOpportunity(item); }}><Sym name="delete" size={14} /> Delete</button>
                        </Dropdown>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <div className="detail-empty-state">
              <p className="detail-empty-title">No opportunities yet</p>
              <p className="detail-empty-body">Track a target company this fund is pursuing, even before an LOI or purchase price is known.</p>
              <button type="button" className="dark-action" onClick={() => setOpportunityModal(true)}><Sym name="apartment" size={15} /> Add Opportunity</button>
            </div>
          )}
        </div>
      )}

      {activeTab === "Search Capital & Investors" && (
        <div className="detail-card">
          {!investmentsLoaded ? null : investments.length ? (
            <>
              <div className="investor-stats">
                <div className="investor-stat">
                  <span className="investor-stat-label">Investors</span>
                  <span className="investor-stat-value">{fund.investor_count}</span>
                </div>
                <div className="investor-stat">
                  <span className="investor-stat-label">Known Search Capital Raised</span>
                  <span className="investor-stat-value">{formatMoney(fund.known_investment_amount) ?? "Not on file"}</span>
                </div>
                <div className="investor-stat">
                  <span className="investor-stat-label">Endurance Backed</span>
                  <span className="investor-stat-value">{fund.endurance_backed ? "Yes" : "No"}</span>
                </div>
              </div>
              <div style={{ alignItems: "center", display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                <span className="dossier-label">Investors</span>
                <button type="button" className="link-button" onClick={() => setInvestorModal(true)}>+ Add Investor</button>
              </div>
              <table className="investor-table">
                <thead>
                  <tr>
                    <th>Investor</th>
                    <th>Amount</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th className="actions-col"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {investments.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.investor_organization_name}</strong></td>
                      <td>{formatMoney(item.amount) ?? "Not on file"}</td>
                      <td>{formatMonthYear(item.invested_at) ?? "Not on file"}</td>
                      <td>{item.investment_type ?? "Not on file"}</td>
                      <td>{item.status ? COMMITMENT_STATUS_LABELS[item.status] : "Not on file"}</td>
                      <td className="actions-col">
                        <Dropdown label={<Sym name="more_horiz" size={14} />} open={openInvestmentMenuId === item.id} onToggle={() => setOpenInvestmentMenuId((current) => current === item.id ? null : item.id)} onDismiss={() => setOpenInvestmentMenuId(null)} menuClassName="activity-row-menu">
                          <button type="button" onClick={() => { setOpenInvestmentMenuId(null); setEditingInvestment(item); }}><Sym name="edit" size={14} /> Edit</button>
                          <button type="button" className="danger-item" onClick={() => { setOpenInvestmentMenuId(null); setPendingDeleteInvestment(item); }}><Sym name="delete" size={14} /> Remove from Fund</button>
                        </Dropdown>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <div className="detail-empty-state">
              <p className="detail-empty-title">No investors yet</p>
              <p className="detail-empty-body">Record an investor backing this fund&apos;s search, even before the amount or terms are known.</p>
              <button type="button" className="dark-action" onClick={() => setInvestorModal(true)}><Sym name="person_add" size={15} /> Add Investor</button>
            </div>
          )}
        </div>
      )}

      {activeTab === "Activity" && (
        <div className="detail-card">
          {!interactionsLoaded ? null : interactions.length ? (
            <ul className="activity-stream">
              {interactions.map((item) => {
                const tone = item.interaction_type === "meeting" ? "teal" : item.interaction_type === "note" ? "purple" : "gray";
                return (
                  <li key={item.id}>
                    <span className={`activity-dot ${tone}`} />
                    <div>
                      <div className="activity-stream-head">
                        <b style={{ alignItems: "center", display: "inline-flex", gap: 5 }}>
                          <Sym name={INTERACTION_ICON[item.interaction_type]} size={13} />
                          {titleCase(item.interaction_type)}
                          {" · "}
                          <button type="button" className="relationship-card-title" style={{ fontSize: "inherit", fontWeight: 700 }} onClick={() => onOpenPerson(item.person_id)}>{item.person_name}</button>
                        </b>
                        <span className="activity-stream-actions">
                          <span>{relativeTime(item.occurred_at)}</span>
                          <Dropdown label={<Sym name="more_horiz" size={14} />} open={openInteractionMenuId === item.id} onToggle={() => setOpenInteractionMenuId((current) => current === item.id ? null : item.id)} onDismiss={() => setOpenInteractionMenuId(null)} menuClassName="activity-row-menu">
                            <button type="button" onClick={() => { setOpenInteractionMenuId(null); setEditingInteraction(item); }}><Sym name="edit" size={14} /> Edit</button>
                            <button type="button" className="danger-item" onClick={() => { setOpenInteractionMenuId(null); setPendingDeleteInteraction(item); }}><Sym name="delete" size={14} /> Delete</button>
                          </Dropdown>
                        </span>
                      </div>
                      {item.summary && <p>{item.summary}</p>}
                      {item.logged_by_name && <p>Logged by {item.logged_by_name}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="detail-empty-state">
              <p className="detail-empty-title">No activity yet</p>
              <p className="detail-empty-body">Calls, meetings, and notes logged about this fund — from any person&apos;s page, or from here — will appear together.</p>
              <button type="button" className="dark-action" onClick={() => setInteractionModal(true)}><Sym name="phone_in_talk" size={15} /> Log Interaction</button>
            </div>
          )}
        </div>
      )}

      {concludeModalOpen && (
        <ConcludeSearchModal
          fund={fund}
          onClose={() => setConcludeModalOpen(false)}
          onConcluded={() => { onFundChanged(); refreshInteractions(); showToast("Search concluded."); }}
        />
      )}

      {interactionModal && (
        <LogInteractionModal
          people={fund.searchers.map((searcher) => ({ id: searcher.person_id, name: searcher.name }))}
          relatedOrganizations={[{ id: fund.organization_id, name: fund.name }]}
          defaultOrganizationId={fund.organization_id}
          teamMembers={teamMembers}
          onClose={() => setInteractionModal(false)}
          onLogged={(interaction) => { setInteractions((current) => [interaction, ...current].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))); showToast("Interaction logged."); }}
        />
      )}
      {editingInteraction && (
        <LogInteractionModal
          interaction={editingInteraction}
          relatedOrganizations={[{ id: fund.organization_id, name: fund.name }]}
          teamMembers={teamMembers}
          onClose={() => setEditingInteraction(null)}
          onLogged={(saved) => setInteractions((current) => current.map((item) => (item.id === saved.id ? saved : item)).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)))}
        />
      )}
      {pendingDeleteInteraction && (
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteInteraction(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>CONFIRM DELETE</span><h2>Are you sure?</h2></div>
              <button onClick={() => setPendingDeleteInteraction(null)} aria-label="Close">×</button>
            </div>
            <p>Delete this logged interaction? This cannot be undone.</p>
            {deleteInteractionError && <p className="form-error">{deleteInteractionError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingDeleteInteraction(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmDeleteInteraction}>Delete</button>
            </div>
          </section>
        </div>
      )}

      {editingCompany && (
        <EditOperatingCompanyModal
          company={editingCompany}
          onClose={() => setEditingCompany(null)}
          onSaved={() => { onFundChanged(); showToast("Operating company updated."); }}
        />
      )}
      {editingSearcher && (
        <EditPersonModal
          person={editingSearcher}
          onClose={() => setEditingSearcher(null)}
          onSaved={() => { onFundChanged(); showToast("Person updated."); }}
        />
      )}
      {lifecycleSearcher && (
        <LifecycleModal
          person={lifecycleSearcher}
          onClose={() => setLifecycleSearcher(null)}
          onChanged={() => { onFundChanged(); refreshInteractions(); showToast("Stage updated."); }}
        />
      )}
      {ownershipModalCompany && (
        <OwnershipModal
          fundOrganizationId={fund.organization_id}
          fundName={fund.name}
          companyName={ownershipModalCompany.name}
          companyOrganizationId={ownershipModalCompany.organization_id}
          ownership={currentStakeFor(ownershipModalCompany.organization_id)}
          onClose={() => setOwnershipModalCompany(null)}
          onSaved={(saved) => {
            setOwnership((current) => [...current.filter((item) => item.id !== saved.id), saved]);
            onFundChanged();
            showToast("Ownership saved.");
          }}
        />
      )}
      {pendingDeleteOwnership && (
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteOwnership(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>CONFIRM DELETE</span><h2>Are you sure?</h2></div>
              <button onClick={() => setPendingDeleteOwnership(null)} aria-label="Close">×</button>
            </div>
            <p>Delete the ownership stake in {pendingDeleteOwnership.owned_organization_name}? This cannot be undone.</p>
            {deleteOwnershipError && <p className="form-error">{deleteOwnershipError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingDeleteOwnership(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={async () => { await confirmDeleteOwnership(); onFundChanged(); }}>Delete</button>
            </div>
          </section>
        </div>
      )}
      {investorModal && (
        <AddInvestorModal
          recipientOrganizationId={fund.organization_id}
          fundName={fund.name}
          onClose={() => setInvestorModal(false)}
          onSaved={(saved) => { setInvestments((current) => [saved, ...current]); onFundChanged(); showToast("Investor added."); }}
        />
      )}
      {editingInvestment && (
        <AddInvestorModal
          recipientOrganizationId={fund.organization_id}
          fundName={fund.name}
          investment={editingInvestment}
          onClose={() => setEditingInvestment(null)}
          onSaved={(saved) => { setInvestments((current) => current.map((item) => (item.id === saved.id ? saved : item))); onFundChanged(); showToast("Investment updated."); }}
        />
      )}
      {pendingDeleteInvestment && (
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteInvestment(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>REMOVE INVESTOR</span><h2>Remove from this fund?</h2></div>
              <button onClick={() => setPendingDeleteInvestment(null)} aria-label="Close">×</button>
            </div>
            <p>This removes {pendingDeleteInvestment.investor_organization_name}&apos;s investment record from {fund.name} only — {pendingDeleteInvestment.investor_organization_name} itself, and any other funds it&apos;s invested in, are unaffected. This cannot be undone.</p>
            {deleteInvestmentError && <p className="form-error">{deleteInvestmentError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingDeleteInvestment(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmDeleteInvestment}>Remove</button>
            </div>
          </section>
        </div>
      )}

      {opportunityModal && (
        <AddOpportunityModal
          fundOrganizationId={fund.organization_id}
          fundName={fund.name}
          searchers={fund.searchers}
          onClose={() => setOpportunityModal(false)}
          onSaved={(saved) => { setOpportunities((current) => [saved, ...current]); showToast("Opportunity added."); }}
        />
      )}
      {editingOpportunity && (
        <AddOpportunityModal
          fundOrganizationId={fund.organization_id}
          fundName={fund.name}
          searchers={fund.searchers}
          opportunity={editingOpportunity}
          onClose={() => setEditingOpportunity(null)}
          onSaved={(saved) => { setOpportunities((current) => current.map((item) => (item.id === saved.id ? saved : item))); showToast("Opportunity updated."); }}
        />
      )}
      {pendingDeleteOpportunity && (
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteOpportunity(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>CONFIRM DELETE</span><h2>Are you sure?</h2></div>
              <button onClick={() => setPendingDeleteOpportunity(null)} aria-label="Close">×</button>
            </div>
            <p>Delete the opportunity with {pendingDeleteOpportunity.target_company_name}? This cannot be undone.</p>
            {deleteOpportunityError && <p className="form-error">{deleteOpportunityError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingDeleteOpportunity(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmDeleteOpportunity}>Delete</button>
            </div>
          </section>
        </div>
      )}

      {addSearcherOpen && (
        <AddSearcherModal
          fund={fund}
          onClose={() => setAddSearcherOpen(false)}
          onAdded={() => { onFundChanged(); showToast("Searcher added."); }}
          onCreateNew={() => { setAddSearcherOpen(false); setAddPersonOpen(true); }}
        />
      )}
      {addPersonOpen && (
        <AddPersonModal
          initialStage="searcher"
          initialSearchFundId={fund.organization_id}
          onClose={() => setAddPersonOpen(false)}
          onCreated={() => { onFundChanged(); showToast("Searcher added."); }}
        />
      )}
      {addPortfolioOpen && (
        <AddPortfolioCompanyModal
          fund={fund}
          onClose={() => setAddPortfolioOpen(false)}
          onAdded={() => { onFundChanged(); refreshInteractions(); showToast("Portfolio company added."); }}
        />
      )}
    </div>
  );
}
