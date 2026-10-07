"use client";

import { useEffect, useState } from "react";

import AddBoardMemberModal from "@/components/add-board-member-modal";
import AddInvestorModal from "@/components/add-investor-modal";
import AddOperatorModal from "@/components/add-operator-modal";
import Dropdown from "@/components/dropdown";
import EditAcquisitionDateModal from "@/components/edit-acquisition-date-modal";
import EditBoardSeatModal from "@/components/edit-board-seat-modal";
import EndOperatorRoleModal from "@/components/end-operator-role-modal";
import ExitCompanyModal from "@/components/exit-company-modal";
import LogInteractionModal from "@/components/log-interaction-modal";
import OwnershipModal from "@/components/ownership-modal";
import RecordAcquisitionModal from "@/components/record-acquisition-modal";
import { showToast } from "@/components/toast";
import { deleteInvestment, fetchInvestments } from "@/features/investments/api";
import { InvestmentRecord } from "@/features/investments/types";
import { fetchCompanyOpportunities, fetchOperatorHistory, reactivateOperatingCompany, undoAcquisition } from "@/features/operating-companies/api";
import { CompanyOpportunity, OperatingCompanyRecord, OperatorPeriod } from "@/features/operating-companies/types";
import { OPPORTUNITY_SOURCE_LABELS, OPPORTUNITY_STAGE_LABELS } from "@/features/opportunities/types";
import { deleteOrganizationRole, fetchOrganizationRoles, OrganizationRoleRecord, updateOrganizationRole } from "@/features/organizations/api";
import { deleteOwnership, fetchOwnershipHistory } from "@/features/ownership/api";
import { OwnershipRecord } from "@/features/ownership/types";
import { deleteInteraction, fetchOrganizationInteractions } from "@/features/people/api";
import { Interaction, InteractionType, TeamMember } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { COMMITMENT_STATUS_LABELS } from "@/features/search-funds/types";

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

/** Longer-than-two-letter abbreviations that must stay uppercase ("Austin, TX, USA", not "Usa"). */
const COUNTRY_CODES = new Set(["USA", "UAE", "UK"]);

/** Short, non-sequential display code — a label only, not a claim of a real external record id. */
function recordCode(id: string) {
  return `OC-${id.replace(/-/g, "").slice(-4).toUpperCase()}`;
}

function titleCaseLocation(value: string): string {
  return value.replace(/[A-Za-z]+/g, (word) => (word.length <= 2 || COUNTRY_CODES.has(word.toUpperCase()) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()));
}

function formatDate(iso: string | null | undefined, options: Intl.DateTimeFormatOptions): string | null {
  if (!iso) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = dateOnly ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) : new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, options);
}

function formatMonthYear(iso: string | null): string | null {
  return formatDate(iso, { month: "short", year: "numeric" });
}

/** The exact day, for dates that get corrected and so need more than month precision. */
function formatFullDate(iso: string | null | undefined): string | null {
  return formatDate(iso, { day: "numeric", month: "short", year: "numeric" });
}

function formatMoney(value: string | null): string | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `$${parsed.toLocaleString()}` : null;
}

/** Newest stake first; a stake with no start date sorts last. */
function sortStakes(stakes: OwnershipRecord[]): OwnershipRecord[] {
  return [...stakes].sort((a, b) => (b.effective_from ?? "").localeCompare(a.effective_from ?? ""));
}

const TABS = ["Overview", "History", "Pipeline", "Investors", "Activity"] as const;
type Tab = (typeof TABS)[number];

export default function OperatingCompanyDetail({
  company,
  onBack,
  onEdit,
  onDelete,
  onOpenPerson,
  onOpenSearchFund,
  onCompanyChanged,
  teamMembers,
}: {
  company: OperatingCompanyRecord;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenPerson: (personId: string) => void;
  onOpenSearchFund: (organizationId: string) => void;
  /** Refreshes the Operating Companies list after something here changes its aggregated counts. */
  onCompanyChanged: () => void;
  teamMembers: TeamMember[];
}) {
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [ownershipHistory, setOwnershipHistory] = useState<OwnershipRecord[]>([]);
  // The stake that is in force now; closed ones (with an end date) are history.
  const ownership = ownershipHistory.find((stake) => !stake.effective_to);
  const [ownershipModalOpen, setOwnershipModalOpen] = useState(false);
  // Editing corrects the current stake; replacing records that it changed and keeps the old one.
  const [replacingStake, setReplacingStake] = useState(false);
  const [pendingDeleteOwnership, setPendingDeleteOwnership] = useState<OwnershipRecord | null>(null);
  const [deleteOwnershipError, setDeleteOwnershipError] = useState("");

  const [roles, setRoles] = useState<OrganizationRoleRecord[]>([]);
  const [rolesLoaded, setRolesLoaded] = useState(false);
  const [boardMemberModal, setBoardMemberModal] = useState(false);
  const [pendingRemoveRole, setPendingRemoveRole] = useState<OrganizationRoleRecord | null>(null);
  const [removeRoleError, setRemoveRoleError] = useState("");
  const [openRoleMenuId, setOpenRoleMenuId] = useState<string | null>(null);
  const [editingRole, setEditingRole] = useState<OrganizationRoleRecord | null>(null);
  const boardRoles = roles.filter((role) => role.role_type === "board_member" && role.is_current);
  const formerBoardRoles = roles.filter((role) => role.role_type === "board_member" && !role.is_current);
  const [operatorHistory, setOperatorHistory] = useState<OperatorPeriod[]>([]);
  const [operatorHistoryLoaded, setOperatorHistoryLoaded] = useState(false);
  const [opportunities, setOpportunities] = useState<CompanyOpportunity[]>([]);
  const [opportunitiesLoaded, setOpportunitiesLoaded] = useState(false);
  // Reload the history when the current operators change (an acquisition or exit recorded elsewhere).
  const operatorsKey = company.operators.map((operator) => operator.person_id).join(",");

  const [investments, setInvestments] = useState<InvestmentRecord[]>([]);
  const [investmentsLoaded, setInvestmentsLoaded] = useState(false);
  const [investorModal, setInvestorModal] = useState(false);
  const [actingTeamMemberId] = useActingTeamMember();
  // Bumped after an event that changes seats or activity here (exit, undo), so those lists reload.
  const [relatedVersion, setRelatedVersion] = useState(0);
  const [editingAcquisitionDate, setEditingAcquisitionDate] = useState(false);
  const [addOperatorModal, setAddOperatorModal] = useState(false);
  const [exitModal, setExitModal] = useState(false);
  const [confirmingUndoAcquisition, setConfirmingUndoAcquisition] = useState(false);
  const [undoAcquisitionError, setUndoAcquisitionError] = useState("");
  const [endingOperator, setEndingOperator] = useState<{ personId: string; name: string } | null>(null);
  const [acquisitionModal, setAcquisitionModal] = useState(false);
  const [editingInvestment, setEditingInvestment] = useState<InvestmentRecord | null>(null);
  const [pendingDeleteInvestment, setPendingDeleteInvestment] = useState<InvestmentRecord | null>(null);
  const [deleteInvestmentError, setDeleteInvestmentError] = useState("");
  const [openInvestmentMenuId, setOpenInvestmentMenuId] = useState<string | null>(null);

  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [interactionsLoaded, setInteractionsLoaded] = useState(false);
  const [interactionModal, setInteractionModal] = useState(false);
  const [editingInteraction, setEditingInteraction] = useState<Interaction | null>(null);
  const [pendingDeleteInteraction, setPendingDeleteInteraction] = useState<Interaction | null>(null);
  const [deleteInteractionError, setDeleteInteractionError] = useState("");
  const [openInteractionMenuId, setOpenInteractionMenuId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the company changes, before that company's own fetch resolves
    setRolesLoaded(false);
    fetchOrganizationRoles(company.organization_id)
      .then((items) => { if (!cancelled) setRoles(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setRolesLoaded(true); });
    return () => { cancelled = true; };
  }, [company.organization_id, relatedVersion]);

  useEffect(() => {
    let cancelled = false;
    fetchOwnershipHistory(company.organization_id)
      .then((items) => { if (!cancelled) setOwnershipHistory(items); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [company.organization_id]);

  useEffect(() => {
    let cancelled = false;
    fetchOperatorHistory(company.organization_id)
      .then((items) => { if (!cancelled) setOperatorHistory(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setOperatorHistoryLoaded(true); });
    return () => { cancelled = true; };
  }, [company.organization_id, operatorsKey]);

  useEffect(() => {
    let cancelled = false;
    fetchCompanyOpportunities(company.organization_id)
      .then((items) => { if (!cancelled) setOpportunities(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setOpportunitiesLoaded(true); });
    return () => { cancelled = true; };
  }, [company.organization_id]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the company changes, before that company's own fetch resolves
    setInvestmentsLoaded(false);
    fetchInvestments(company.organization_id)
      .then((items) => { if (!cancelled) setInvestments(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setInvestmentsLoaded(true); });
    return () => { cancelled = true; };
  }, [company.organization_id]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the company changes, before that company's own fetch resolves
    setInteractionsLoaded(false);
    fetchOrganizationInteractions(company.organization_id)
      .then((items) => { if (!cancelled) setInteractions(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setInteractionsLoaded(true); });
    return () => { cancelled = true; };
  }, [company.organization_id, relatedVersion]);

  /** After any acquisition/exit/operator change: refresh the list data and the lists on this page. */
  function companyEventRecorded(message: string) {
    onCompanyChanged();
    setRelatedVersion((version) => version + 1);
    showToast(message);
  }

  async function confirmUndoAcquisition() {
    setUndoAcquisitionError("");
    try {
      await undoAcquisition(company.organization_id, actingTeamMemberId);
      setConfirmingUndoAcquisition(false);
      companyEventRecorded("Acquisition undone.");
    } catch (error) {
      setUndoAcquisitionError(error instanceof Error ? error.message : "Could not undo this acquisition.");
    }
  }

  async function reactivate() {
    try {
      await reactivateOperatingCompany(company.organization_id);
      companyEventRecorded("Company reactivated.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not reactivate this company.");
    }
  }

  async function confirmDeleteOwnership() {
    if (!pendingDeleteOwnership) return;
    setDeleteOwnershipError("");
    try {
      await deleteOwnership(pendingDeleteOwnership.id);
      setOwnershipHistory((current) => current.filter((stake) => stake.id !== pendingDeleteOwnership.id));
      setPendingDeleteOwnership(null);
      showToast("Ownership stake deleted.");
    } catch (error) {
      setDeleteOwnershipError(error instanceof Error ? error.message : "Could not delete this stake.");
    }
  }

  /** Retires a board seat as of today. The record stays, under Board History. */
  async function endSeat(role: OrganizationRoleRecord) {
    try {
      const saved = await updateOrganizationRole(role.id, { ends_at: new Date().toLocaleDateString("en-CA") });
      setRoles((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      onCompanyChanged();
      showToast("Board seat ended.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not end this board seat.");
    }
  }

  async function confirmRemoveRole() {
    if (!pendingRemoveRole) return;
    setRemoveRoleError("");
    try {
      await deleteOrganizationRole(pendingRemoveRole.id);
      setRoles((current) => current.filter((item) => item.id !== pendingRemoveRole.id));
      setPendingRemoveRole(null);
      onCompanyChanged();
      showToast("Board member removed.");
    } catch (error) {
      setRemoveRoleError(error instanceof Error ? error.message : "Could not remove this board member.");
    }
  }

  async function confirmDeleteInvestment() {
    if (!pendingDeleteInvestment) return;
    setDeleteInvestmentError("");
    try {
      await deleteInvestment(pendingDeleteInvestment.id);
      setInvestments((current) => current.filter((item) => item.id !== pendingDeleteInvestment.id));
      setPendingDeleteInvestment(null);
      onCompanyChanged();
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

  // Anyone with a connection to the company can be logged against — current people first — with a
  // label for how they're connected, since the same name can be an operator and a director.
  const interactionPeople = (() => {
    const people = new Map<string, { name: string; labels: Set<string>; rank: number }>();
    const add = (id: string, name: string, label: string, rank: number) => {
      const entry = people.get(id);
      if (entry) {
        entry.labels.add(label);
        entry.rank = Math.min(entry.rank, rank);
      } else {
        people.set(id, { name, labels: new Set([label]), rank });
      }
    };
    company.operators.forEach((operator) => add(operator.person_id, operator.name, "Operator", 0));
    boardRoles.forEach((role) => add(role.person_id, role.person_name, "Board member", 1));
    operatorHistory.filter((period) => !period.is_current).forEach((period) => add(period.person_id, period.name, "Former operator", 2));
    formerBoardRoles.forEach((role) => add(role.person_id, role.person_name, "Former board member", 3));
    return Array.from(people.entries())
      .sort(([, a], [, b]) => a.rank - b.rank || a.name.localeCompare(b.name))
      .map(([id, entry]) => ({ id, name: `${entry.name} — ${Array.from(entry.labels).join(", ")}` }));
  })();

  return (
    <div className="fund-detail">
      <div className="pd-topbar">
        <div className="pd-topbar-left">
          <button type="button" className="breadcrumb-link" onClick={onBack}>
            <Sym name="explore" size={14} /> Operating Companies
          </button>
          <span className="text-outline-variant">/</span>
          <b className="breadcrumb-current">{company.name}</b>
          <span className="breadcrumb-code">{recordCode(company.organization_id)}</span>
        </div>
      </div>

      <div className="detail-header">
        <div className="detail-title-row">
          <h1>{company.name}</h1>
          <span className="detail-pill">Operating Company</span>
          {company.status !== "active" && <span className="detail-pill">{titleCase(company.status)}</span>}
        </div>
        <div className="detail-meta-row detail-meta-row-primary">
          {[
            company.industry,
            company.parent_organization_name ? `Acquired by ${company.parent_organization_name}` : null,
            company.headquarters_display ? titleCaseLocation(company.headquarters_display) : null,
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
            {company.status === "exited" ? (
              <button type="button" onClick={() => { setMoreMenuOpen(false); reactivate(); }}>
                <Sym name="undo" size={15} /> Reactivate
              </button>
            ) : (
              <button type="button" onClick={() => { setMoreMenuOpen(false); setExitModal(true); }}>
                <Sym name="logout" size={15} /> Mark as Exited
              </button>
            )}
            <button type="button" className="danger-item" onClick={() => { setMoreMenuOpen(false); onDelete(); }}>
              <Sym name="delete" size={15} /> Delete Operating Company
            </button>
          </Dropdown>
        </div>
        <div className="detail-tabs">
          {TABS.map((tab) => (
            <button type="button" key={tab} className={activeTab === tab ? "selected" : ""} onClick={() => setActiveTab(tab)}>
              {tab}
              {tab === "Activity" && <span>{interactions.length}</span>}
              {tab === "Investors" && <span>{investments.length}</span>}
              {tab === "Pipeline" && <span>{opportunities.length}</span>}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "Overview" && (
        <>
          <div className="summary-card-grid two">
            <div className="detail-card">
              <div className="detail-card-head">
                <Sym name="folder" size={18} className="lifecycle-icon" />
                <h3>Company Dossier</h3>
                <span className="dossier-label dossier-label--end">{recordCode(company.organization_id)}</span>
              </div>
              <div className="dossier-rows dossier-rows--single">
                <div className="dossier-row"><span className="dossier-row-label">Website</span><span className="dossier-row-value">{company.website ? <a className="linkedin-link" href={company.website} target="_blank" rel="noreferrer">{company.website.replace(/^https?:\/\//, "")}</a> : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Sector</span><span className="dossier-row-value">{company.industry ?? "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Industry Detail</span><span className="dossier-row-value">{company.industry_detail ?? "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Headquarters</span><span className="dossier-row-value">{company.headquarters_display ? titleCaseLocation(company.headquarters_display) : "Not on file"}</span></div>
                <div className="dossier-row">
                  <span className="dossier-row-label">Search Fund</span>
                  <span className="dossier-row-value">
                    {company.parent_organization_id && company.parent_organization_name ? (
                      <button type="button" className="relationship-card-title is-inline" onClick={() => onOpenSearchFund(company.parent_organization_id!)}>
                        {company.parent_organization_name}
                      </button>
                    ) : (
                      <span className="inline-actions">
                        Not yet acquired
                        <button type="button" className="link-button" onClick={() => setAcquisitionModal(true)}>Record Acquisition</button>
                      </span>
                    )}
                  </span>
                </div>
                {company.parent_organization_id && (
                  <div className="dossier-row">
                    <span className="dossier-row-label">Acquired On</span>
                    <span className="dossier-row-value inline-actions">
                      {formatFullDate(company.acquired_on) ?? "Not on file"}
                      <button type="button" className="link-button" onClick={() => setEditingAcquisitionDate(true)}>{company.acquired_on ? "Correct" : "Set date"}</button>
                      <button type="button" className="link-button link-button--danger" onClick={() => { setUndoAcquisitionError(""); setConfirmingUndoAcquisition(true); }}>Undo acquisition</button>
                    </span>
                  </div>
                )}
                {company.status === "exited" && (
                  <div className="dossier-row"><span className="dossier-row-label">Exited On</span><span className="dossier-row-value">{formatFullDate(company.exited_on) ?? "Not on file"}</span></div>
                )}
                <div className="dossier-row">
                  <span className="dossier-row-label" title="The share of this company held by its search fund — separate from each investor's own Ownership %">Fund Ownership</span>
                  <span className="dossier-row-value">
                    <span className="inline-actions">
                      {ownership?.ownership_percentage ? `${Number(ownership.ownership_percentage)}%` : "Not on file"}
                      {company.parent_organization_id && (
                        <button type="button" className="link-button" onClick={() => { setReplacingStake(false); setOwnershipModalOpen(true); }}>
                          {ownership ? "Edit" : "Record"}
                        </button>
                      )}
                      {company.parent_organization_id && ownership && (
                        <button type="button" className="link-button" onClick={() => { setReplacingStake(true); setOwnershipModalOpen(true); }}>
                          New stake
                        </button>
                      )}
                      {ownership && (
                        <button type="button" className="link-button" onClick={() => setPendingDeleteOwnership(ownership)}>
                          Delete
                        </button>
                      )}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="detail-card">
              <div className="detail-card-head">
                <Sym name="groups" size={18} className="lifecycle-icon" />
                <h3>Operators</h3>
                <button type="button" className="link-button push-end" onClick={() => setAddOperatorModal(true)}>+ Add Operator</button>
              </div>
              {company.operators.length > 0 ? (
                <div className="summary-card-grid summary-card-grid--single">
                  {company.operators.map((operator) => (
                    <div className="relationship-card" key={operator.person_id}>
                      <div className="relationship-card-head">
                        <button type="button" className="relationship-card-title" onClick={() => onOpenPerson(operator.person_id)}>
                          {operator.name} <Sym name="arrow_forward" size={13} />
                        </button>
                        <span className="inline-actions">
                          <span className="relationship-card-type">Operator</span>
                          <button type="button" className="link-button" onClick={() => setEndingOperator({ personId: operator.person_id, name: operator.name })}>End Role</button>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="field-hint">No current operator on file. Use Add Operator, or record an acquisition for a search fund&apos;s searchers.</p>
              )}
              <div className="detail-card-head detail-card-head--spaced">
                <Sym name="workspace_premium" size={18} className="lifecycle-icon" />
                <h3>Board Members</h3>
                <button type="button" className="link-button push-end" onClick={() => setBoardMemberModal(true)}>+ Add Board Member</button>
              </div>
              {!rolesLoaded ? null : boardRoles.length > 0 ? (
                <div className="summary-card-grid summary-card-grid--single">
                  {boardRoles.map((role) => (
                    <div className="relationship-card" key={role.id}>
                      <div className="relationship-card-head">
                        <button type="button" className="relationship-card-title" onClick={() => onOpenPerson(role.person_id)}>
                          {role.person_name} <Sym name="arrow_forward" size={13} />
                        </button>
                        <span className="inline-actions">
                          <span className="relationship-card-type">{role.title ?? "Board Member"}</span>
                          <Dropdown label={<Sym name="more_horiz" size={14} />} open={openRoleMenuId === role.id} onToggle={() => setOpenRoleMenuId((current) => current === role.id ? null : role.id)} onDismiss={() => setOpenRoleMenuId(null)} menuClassName="activity-row-menu">
                            <button type="button" onClick={() => { setOpenRoleMenuId(null); setEditingRole(role); }}><Sym name="edit" size={14} /> Edit Seat</button>
                            <button type="button" onClick={() => { setOpenRoleMenuId(null); endSeat(role); }}><Sym name="event_busy" size={14} /> End Seat</button>
                            <button type="button" className="danger-item" onClick={() => { setOpenRoleMenuId(null); setPendingRemoveRole(role); }}><Sym name="delete" size={14} /> Delete (entered in error)</button>
                          </Dropdown>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="field-hint">No board members on file yet.</p>
              )}
            </div>
          </div>
        </>
      )}

      {activeTab === "History" && (
        <>
          <div className="detail-card">
            <div className="detail-card-head">
              <Sym name="groups" size={18} className="lifecycle-icon" />
              <h3>Operating History</h3>
            </div>
            {!operatorHistoryLoaded ? null : operatorHistory.length > 0 ? (
              <table className="investor-table">
                <thead>
                  <tr><th>Operator</th><th>Status</th><th>From</th><th>To</th></tr>
                </thead>
                <tbody>
                  {operatorHistory.map((period, index) => (
                    <tr key={`${period.person_id}-${index}`}>
                      <td>
                        <button type="button" className="relationship-card-title is-inline" onClick={() => onOpenPerson(period.person_id)}>{period.name}</button>
                      </td>
                      <td>{period.is_current ? "Current" : "Former"}</td>
                      <td>{formatMonthYear(period.started_on) ?? "Not on file"}</td>
                      <td>{period.is_current ? "Present" : formatMonthYear(period.ended_on) ?? "Not on file"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="field-hint">No one has been recorded as an operator of this company yet.</p>
            )}
          </div>

          <div className="detail-card">
            <div className="detail-card-head">
              <Sym name="workspace_premium" size={18} className="lifecycle-icon" />
              <h3>Board History</h3>
            </div>
            {!rolesLoaded ? null : formerBoardRoles.length > 0 ? (
              <table className="investor-table">
                <thead>
                  <tr><th>Former Board Member</th><th>Title</th><th>From</th><th>To</th><th className="actions-col"><span className="visually-hidden">Actions</span></th></tr>
                </thead>
                <tbody>
                  {formerBoardRoles.map((role) => (
                    <tr key={role.id}>
                      <td>
                        <button type="button" className="relationship-card-title is-inline" onClick={() => onOpenPerson(role.person_id)}>{role.person_name}</button>
                      </td>
                      <td>{role.title ?? "Board Member"}</td>
                      <td>{formatMonthYear(role.starts_at) ?? "Not on file"}</td>
                      <td>{formatMonthYear(role.ends_at) ?? "Not on file"}</td>
                      <td className="actions-col">
                        <Dropdown label={<Sym name="more_horiz" size={14} />} open={openRoleMenuId === role.id} onToggle={() => setOpenRoleMenuId((current) => current === role.id ? null : role.id)} onDismiss={() => setOpenRoleMenuId(null)} menuClassName="activity-row-menu">
                          <button type="button" onClick={() => { setOpenRoleMenuId(null); setEditingRole(role); }}><Sym name="edit" size={14} /> Edit Seat</button>
                          <button type="button" className="danger-item" onClick={() => { setOpenRoleMenuId(null); setPendingRemoveRole(role); }}><Sym name="delete" size={14} /> Remove Record</button>
                        </Dropdown>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="field-hint">No former board members. Ending a seat from the Overview moves it here.</p>
            )}
          </div>

          <div className="detail-card">
            <div className="detail-card-head">
              <Sym name="pie_chart" size={18} className="lifecycle-icon" />
              <h3>Ownership History</h3>
            </div>
            {ownershipHistory.length > 0 ? (
              <table className="investor-table">
                <thead>
                  <tr><th>Owner</th><th>Type</th><th>Stake</th><th>From</th><th>To</th></tr>
                </thead>
                <tbody>
                  {ownershipHistory.map((stake) => (
                    <tr key={stake.id}>
                      <td>
                        <button type="button" className="relationship-card-title is-inline" onClick={() => onOpenSearchFund(stake.owner_organization_id)}>{stake.owner_organization_name}</button>
                      </td>
                      <td>{stake.ownership_type}</td>
                      <td>{stake.ownership_percentage ? `${Number(stake.ownership_percentage)}%` : "Not on file"}</td>
                      <td>{formatMonthYear(stake.effective_from) ?? "Not on file"}</td>
                      <td>{stake.effective_to ? formatMonthYear(stake.effective_to) ?? "Not on file" : "Current"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="field-hint">No ownership stake has been recorded. When one changes, close the old stake with an end date and record the new one so both stay on the record.</p>
            )}
          </div>
        </>
      )}

      {activeTab === "Pipeline" && (
        <div className="detail-card">
          {!opportunitiesLoaded ? null : opportunities.length > 0 ? (
            <>
              <p className="field-hint field-hint--spaced">Search funds tracking {company.name} as an acquisition target. Deals are managed from each fund&apos;s own Pipeline tab.</p>
              <table className="investor-table">
                <thead>
                  <tr><th>Search Fund</th><th>Stage</th><th>Source</th><th>Owner</th><th>Purchase Price</th><th>Target Close</th></tr>
                </thead>
                <tbody>
                  {opportunities.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button type="button" className="relationship-card-title is-inline" onClick={() => onOpenSearchFund(item.search_fund_organization_id)}>{item.search_fund_name}</button>
                      </td>
                      <td>{OPPORTUNITY_STAGE_LABELS[item.stage]}</td>
                      <td>{OPPORTUNITY_SOURCE_LABELS[item.source]}</td>
                      <td>{item.owner_person_name ?? "Unassigned"}</td>
                      <td>{formatMoney(item.purchase_price) ?? "Not on file"}</td>
                      <td>{formatMonthYear(item.target_close_date) ?? "Not on file"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <div className="detail-empty-state">
              <p className="detail-empty-title">No search fund is pursuing this company</p>
              <p className="detail-empty-body">When a search fund adds {company.name} to its Pipeline as a target, it appears here.</p>
            </div>
          )}
        </div>
      )}

      {activeTab === "Investors" && (
        <div className="detail-card">
          {!investmentsLoaded ? null : investments.length ? (
            <>
              <div className="detail-card-toolbar">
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
                          <button type="button" className="danger-item" onClick={() => { setOpenInvestmentMenuId(null); setPendingDeleteInvestment(item); }}><Sym name="delete" size={14} /> Remove</button>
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
              <p className="detail-empty-body">Record investors that have invested in this operating company.</p>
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
                        <b className="activity-type-label">
                          <Sym name={INTERACTION_ICON[item.interaction_type]} size={13} />
                          {titleCase(item.interaction_type)}
                          {" · "}
                          <button type="button" className="relationship-card-title is-strong" onClick={() => onOpenPerson(item.person_id)}>{item.person_name}</button>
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
              <p className="detail-empty-body">Calls, meetings, and notes logged about this company will appear here.</p>
              <button type="button" className="dark-action" onClick={() => setInteractionModal(true)}><Sym name="phone_in_talk" size={15} /> Log Interaction</button>
            </div>
          )}
        </div>
      )}

      {ownershipModalOpen && company.parent_organization_id && (
        <OwnershipModal
          fundOrganizationId={company.parent_organization_id}
          fundName={company.parent_organization_name ?? "This fund"}
          companyName={company.name}
          companyOrganizationId={company.organization_id}
          ownership={ownership}
          replacing={replacingStake}
          onClose={() => setOwnershipModalOpen(false)}
          onSaved={(saved) => {
            if (replacingStake) {
              // The old stake was closed server-side too, so reload rather than patch one row.
              fetchOwnershipHistory(company.organization_id).then(setOwnershipHistory).catch(() => setOwnershipHistory((current) => sortStakes([saved, ...current])));
            } else {
              setOwnershipHistory((current) => sortStakes([saved, ...current.filter((stake) => stake.id !== saved.id)]));
            }
            onCompanyChanged();
            showToast(replacingStake ? "New stake recorded." : "Ownership saved.");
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
            <p>Delete this ownership stake? This cannot be undone.</p>
            {deleteOwnershipError && <p className="form-error">{deleteOwnershipError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingDeleteOwnership(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmDeleteOwnership}>Delete</button>
            </div>
          </section>
        </div>
      )}

      {editingRole && (
        <EditBoardSeatModal
          role={editingRole}
          companyName={company.name}
          onClose={() => setEditingRole(null)}
          onSaved={(saved) => { setRoles((current) => current.map((item) => (item.id === saved.id ? saved : item))); onCompanyChanged(); showToast("Board seat updated."); }}
        />
      )}
      {boardMemberModal && (
        <AddBoardMemberModal
          organizationId={company.organization_id}
          companyName={company.name}
          currentBoardMemberIds={boardRoles.filter((role) => !role.ends_at).map((role) => role.person_id)}
          onClose={() => setBoardMemberModal(false)}
          onAdded={(role) => { setRoles((current) => [role, ...current]); onCompanyChanged(); showToast("Board member added."); }}
        />
      )}
      {pendingRemoveRole && (
        <div className="modal-backdrop" onMouseDown={() => setPendingRemoveRole(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>DELETE BOARD SEAT</span><h2>Delete this seat record?</h2></div>
              <button onClick={() => setPendingRemoveRole(null)} aria-label="Close">×</button>
            </div>
            <p>This permanently deletes {pendingRemoveRole.person_name}&apos;s board seat record at {company.name}, including its history. Use End Seat instead when they simply left the board. The person&apos;s own record is unaffected.</p>
            {removeRoleError && <p className="form-error">{removeRoleError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingRemoveRole(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmRemoveRole}>Delete</button>
            </div>
          </section>
        </div>
      )}
      {editingAcquisitionDate && (
        <EditAcquisitionDateModal
          companyId={company.organization_id}
          companyName={company.name}
          fundName={company.parent_organization_name}
          currentDate={company.acquired_on}
          onClose={() => setEditingAcquisitionDate(false)}
          onSaved={() => companyEventRecorded("Acquisition date saved.")}
        />
      )}
      {addOperatorModal && (
        <AddOperatorModal
          companyId={company.organization_id}
          companyName={company.name}
          currentOperatorIds={company.operators.map((operator) => operator.person_id)}
          onClose={() => setAddOperatorModal(false)}
          onAdded={() => companyEventRecorded("Operator added.")}
        />
      )}
      {exitModal && (
        <ExitCompanyModal
          companyId={company.organization_id}
          companyName={company.name}
          operatorCount={company.operators.length}
          boardSeatCount={roles.filter((role) => role.role_type === "board_member" && !role.ends_at).length}
          onClose={() => setExitModal(false)}
          onExited={() => companyEventRecorded("Company marked as exited.")}
        />
      )}
      {confirmingUndoAcquisition && (
        <div className="modal-backdrop" onMouseDown={() => setConfirmingUndoAcquisition(false)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="undo-acq-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>UNDO ACQUISITION</span><h2 id="undo-acq-title">Undo this acquisition?</h2></div>
              <button type="button" onClick={() => setConfirmingUndoAcquisition(false)} aria-label="Close">×</button>
            </div>
            <p>{company.name} stops being recorded as acquired by {company.parent_organization_name}. Searchers the acquisition turned into operators go back to searching, and the fund returns to Searching if this was its only company. The company and its other records stay.</p>
            {undoAcquisitionError && <p className="form-error">{undoAcquisitionError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setConfirmingUndoAcquisition(false)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmUndoAcquisition}>Undo acquisition</button>
            </div>
          </section>
        </div>
      )}
      {endingOperator && (
        <EndOperatorRoleModal
          personId={endingOperator.personId}
          personName={endingOperator.name}
          companyId={company.organization_id}
          companyName={company.name}
          onClose={() => setEndingOperator(null)}
          onEnded={() => { onCompanyChanged(); showToast("Operator role ended."); }}
        />
      )}
      {acquisitionModal && (
        <RecordAcquisitionModal
          companyId={company.organization_id}
          companyName={company.name}
          onClose={() => setAcquisitionModal(false)}
          onRecorded={() => { onCompanyChanged(); showToast("Acquisition recorded."); }}
        />
      )}
      {investorModal && (
        <AddInvestorModal
          recipientOrganizationId={company.organization_id}
          fundName={company.name}
          onClose={() => setInvestorModal(false)}
          onSaved={(saved) => { setInvestments((current) => [saved, ...current]); onCompanyChanged(); showToast("Investor added."); }}
        />
      )}
      {editingInvestment && (
        <AddInvestorModal
          recipientOrganizationId={company.organization_id}
          fundName={company.name}
          investment={editingInvestment}
          onClose={() => setEditingInvestment(null)}
          onSaved={(saved) => { setInvestments((current) => current.map((item) => (item.id === saved.id ? saved : item))); onCompanyChanged(); showToast("Investment updated."); }}
        />
      )}
      {pendingDeleteInvestment && (
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteInvestment(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>REMOVE INVESTOR</span><h2>Remove from this company?</h2></div>
              <button onClick={() => setPendingDeleteInvestment(null)} aria-label="Close">×</button>
            </div>
            <p>This removes {pendingDeleteInvestment.investor_organization_name}&apos;s investment record from {company.name} only. This cannot be undone.</p>
            {deleteInvestmentError && <p className="form-error">{deleteInvestmentError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingDeleteInvestment(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmDeleteInvestment}>Remove</button>
            </div>
          </section>
        </div>
      )}

      {interactionModal && (
        <LogInteractionModal
          people={interactionPeople}
          relatedOrganizations={[{ id: company.organization_id, name: company.name }]}
          defaultOrganizationId={company.organization_id}
          teamMembers={teamMembers}
          onClose={() => setInteractionModal(false)}
          onLogged={(interaction) => { setInteractions((current) => [interaction, ...current].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))); showToast("Interaction logged."); }}
        />
      )}
      {editingInteraction && (
        <LogInteractionModal
          interaction={editingInteraction}
          relatedOrganizations={[{ id: company.organization_id, name: company.name }]}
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
    </div>
  );
}
