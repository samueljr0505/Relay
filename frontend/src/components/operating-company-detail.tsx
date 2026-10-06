"use client";

import { useEffect, useState } from "react";

import AddBoardMemberModal from "@/components/add-board-member-modal";
import AddInvestorModal from "@/components/add-investor-modal";
import Dropdown from "@/components/dropdown";
import LogInteractionModal from "@/components/log-interaction-modal";
import OwnershipModal from "@/components/ownership-modal";
import { showToast } from "@/components/toast";
import { deleteInvestment, fetchInvestments } from "@/features/investments/api";
import { InvestmentRecord } from "@/features/investments/types";
import { OperatingCompanyRecord } from "@/features/operating-companies/types";
import { deleteOrganizationRole, fetchOrganizationRoles, OrganizationRoleRecord } from "@/features/organizations/api";
import { deleteOwnership, fetchOwnership } from "@/features/ownership/api";
import { OwnershipRecord } from "@/features/ownership/types";
import { deleteInteraction, fetchOrganizationInteractions } from "@/features/people/api";
import { Interaction, InteractionType, TeamMember } from "@/features/people/types";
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

/** Short, non-sequential display code — a label only, not a claim of a real external record id. */
function recordCode(id: string) {
  return `OC-${id.replace(/-/g, "").slice(-4).toUpperCase()}`;
}

function titleCaseLocation(value: string): string {
  return value.replace(/[A-Za-z]+/g, (word) => (word.length <= 2 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()));
}

function formatMonthYear(iso: string | null): string | null {
  if (!iso) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = dateOnly ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) : new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function formatMoney(value: string | null): string | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `$${parsed.toLocaleString()}` : null;
}

const TABS = ["Overview", "Investors", "Activity"] as const;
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

  const [ownership, setOwnership] = useState<OwnershipRecord | undefined>(undefined);
  const [ownershipModalOpen, setOwnershipModalOpen] = useState(false);
  const [pendingDeleteOwnership, setPendingDeleteOwnership] = useState<OwnershipRecord | null>(null);
  const [deleteOwnershipError, setDeleteOwnershipError] = useState("");

  const [roles, setRoles] = useState<OrganizationRoleRecord[]>([]);
  const [rolesLoaded, setRolesLoaded] = useState(false);
  const [boardMemberModal, setBoardMemberModal] = useState(false);
  const [pendingRemoveRole, setPendingRemoveRole] = useState<OrganizationRoleRecord | null>(null);
  const [removeRoleError, setRemoveRoleError] = useState("");
  const [openRoleMenuId, setOpenRoleMenuId] = useState<string | null>(null);
  const boardRoles = roles.filter((role) => role.role_type === "board_member");

  const [investments, setInvestments] = useState<InvestmentRecord[]>([]);
  const [investmentsLoaded, setInvestmentsLoaded] = useState(false);
  const [investorModal, setInvestorModal] = useState(false);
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
  }, [company.organization_id]);

  useEffect(() => {
    let cancelled = false;
    if (!company.parent_organization_id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears a stale stake from the previous company when this one has no parent fund
      setOwnership(undefined);
      return;
    }
    fetchOwnership(company.parent_organization_id)
      .then((items) => { if (!cancelled) setOwnership(items.find((item) => item.owned_organization_id === company.organization_id)); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [company.parent_organization_id, company.organization_id]);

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
  }, [company.organization_id]);

  async function confirmDeleteOwnership() {
    if (!pendingDeleteOwnership) return;
    setDeleteOwnershipError("");
    try {
      await deleteOwnership(pendingDeleteOwnership.id);
      setOwnership(undefined);
      setPendingDeleteOwnership(null);
      showToast("Ownership stake deleted.");
    } catch (error) {
      setDeleteOwnershipError(error instanceof Error ? error.message : "Could not delete this stake.");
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

  return (
    <div className="fund-detail">
      <div className="pd-topbar">
        <div className="pd-topbar-left">
          <a onClick={onBack} style={{ alignItems: "center", color: "var(--purple)", cursor: "pointer", display: "inline-flex", gap: 4 }}>
            <Sym name="explore" size={14} /> Operating Companies
          </a>
          <span className="text-outline-variant">/</span>
          <b style={{ color: "var(--ink)", fontWeight: 600 }}>{company.name}</b>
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
                <span className="dossier-label" style={{ marginLeft: "auto" }}>{recordCode(company.organization_id)}</span>
              </div>
              <div className="dossier-rows" style={{ gridTemplateColumns: "1fr" }}>
                <div className="dossier-row"><span className="dossier-row-label">Website</span><span className="dossier-row-value">{company.website ? <a className="linkedin-link" href={company.website} target="_blank" rel="noreferrer">{company.website.replace(/^https?:\/\//, "")}</a> : "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Sector</span><span className="dossier-row-value">{company.industry ?? "Not on file"}</span></div>
                <div className="dossier-row"><span className="dossier-row-label">Headquarters</span><span className="dossier-row-value">{company.headquarters_display ? titleCaseLocation(company.headquarters_display) : "Not on file"}</span></div>
                <div className="dossier-row">
                  <span className="dossier-row-label">Search Fund</span>
                  <span className="dossier-row-value">
                    {company.parent_organization_id && company.parent_organization_name ? (
                      <button type="button" className="relationship-card-title" style={{ fontSize: "inherit", fontWeight: "inherit" }} onClick={() => onOpenSearchFund(company.parent_organization_id!)}>
                        {company.parent_organization_name}
                      </button>
                    ) : "Not yet acquired"}
                  </span>
                </div>
                <div className="dossier-row"><span className="dossier-row-label">Acquired On</span><span className="dossier-row-value">{formatMonthYear(company.acquired_on) ?? "Not on file"}</span></div>
                <div className="dossier-row">
                  <span className="dossier-row-label">Ownership</span>
                  <span className="dossier-row-value">
                    {ownership?.ownership_percentage ? `${Number(ownership.ownership_percentage)}%` : "Not on file"}
                    {company.parent_organization_id && (
                      <button type="button" className="link-button" style={{ marginLeft: 8 }} onClick={() => setOwnershipModalOpen(true)}>
                        {ownership ? "Edit" : "Record"}
                      </button>
                    )}
                    {ownership && (
                      <button type="button" className="link-button" style={{ marginLeft: 8 }} onClick={() => setPendingDeleteOwnership(ownership)}>
                        Delete
                      </button>
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="detail-card">
              <div className="detail-card-head">
                <Sym name="groups" size={18} className="lifecycle-icon" />
                <h3>Operators</h3>
              </div>
              {company.operators.length > 0 ? (
                <div className="summary-card-grid" style={{ gridTemplateColumns: "1fr" }}>
                  {company.operators.map((operator) => (
                    <div className="relationship-card" key={operator.person_id}>
                      <div className="relationship-card-head">
                        <button type="button" className="relationship-card-title" onClick={() => onOpenPerson(operator.person_id)}>
                          {operator.name} <Sym name="arrow_forward" size={13} />
                        </button>
                        <span className="relationship-card-type">Operator</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="field-hint">No current operator on file — recorded from the Person side when someone&apos;s acquisition makes them one.</p>
              )}
              <div className="detail-card-head" style={{ marginTop: 18 }}>
                <Sym name="workspace_premium" size={18} className="lifecycle-icon" />
                <h3>Board Members</h3>
                <button type="button" className="link-button" style={{ marginLeft: "auto" }} onClick={() => setBoardMemberModal(true)}>+ Add Board Member</button>
              </div>
              {!rolesLoaded ? null : boardRoles.length > 0 ? (
                <div className="summary-card-grid" style={{ gridTemplateColumns: "1fr" }}>
                  {boardRoles.map((role) => (
                    <div className="relationship-card" key={role.id}>
                      <div className="relationship-card-head">
                        <button type="button" className="relationship-card-title" onClick={() => onOpenPerson(role.person_id)}>
                          {role.person_name} <Sym name="arrow_forward" size={13} />
                        </button>
                        <span style={{ alignItems: "center", display: "inline-flex", gap: 6 }}>
                          <span className="relationship-card-type">{role.title ?? "Board Member"}</span>
                          <Dropdown label={<Sym name="more_horiz" size={14} />} open={openRoleMenuId === role.id} onToggle={() => setOpenRoleMenuId((current) => current === role.id ? null : role.id)} onDismiss={() => setOpenRoleMenuId(null)} menuClassName="activity-row-menu">
                            <button type="button" className="danger-item" onClick={() => { setOpenRoleMenuId(null); setPendingRemoveRole(role); }}><Sym name="delete" size={14} /> Remove from Board</button>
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

      {activeTab === "Investors" && (
        <div className="detail-card">
          {!investmentsLoaded ? null : investments.length ? (
            <>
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
              <p className="detail-empty-body">Record an investor backing this company — e.g. follow-on capital after the acquisition.</p>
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
          onClose={() => setOwnershipModalOpen(false)}
          onSaved={(saved) => { setOwnership(saved); onCompanyChanged(); showToast("Ownership saved."); }}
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
              <div><span>REMOVE BOARD MEMBER</span><h2>Remove from the board?</h2></div>
              <button onClick={() => setPendingRemoveRole(null)} aria-label="Close">×</button>
            </div>
            <p>This removes {pendingRemoveRole.person_name}&apos;s board seat at {company.name} only — the person&apos;s own record is unaffected.</p>
            {removeRoleError && <p className="form-error">{removeRoleError}</p>}
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={() => setPendingRemoveRole(null)}>Cancel</button>
              <button type="button" className="danger-action confirm-delete" onClick={confirmRemoveRole}>Remove</button>
            </div>
          </section>
        </div>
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
          people={company.operators.map((operator) => ({ id: operator.person_id, name: operator.name }))}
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
