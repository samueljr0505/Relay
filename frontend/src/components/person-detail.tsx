"use client";

import { ReactNode, useEffect, useState } from "react";

import EmploymentModal from "@/components/add-employment-modal";
import Dropdown, { MenuItem } from "@/components/dropdown";
import EditStageDatesModal from "@/components/edit-stage-dates-modal";
import EducationModal from "@/components/education-modal";
import LogInteractionModal from "@/components/log-interaction-modal";
import { showToast } from "@/components/toast";
import detail from "@/components/detail/detail.module.css";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StagePill } from "@/components/ui/stage-pill";
import { deleteEducation, deleteEmployment, deleteInteraction, fetchEducation, fetchEmployment, fetchInteractions, fetchTeamMembers } from "@/features/people/api";
import { Education, Employment, Interaction, InteractionType, LifecyclePeriod, PersonRecord, TeamMember } from "@/features/people/types";
import { usePersonBookmarks } from "@/features/people/view-preferences";
import { updateOrganization } from "@/features/organizations/api";
import { FUND_PHASE_LABEL, SearchFundRecord } from "@/features/search-funds/types";
import { firmLabel } from "@/features/workspace/labels";
import { useWorkspaceName } from "@/features/workspace/workspace-context";
import { cx } from "@/lib/cx";

import styles from "./person-detail.module.css";

const TABS = ["Overview", "Activity", "Relationships", "Investments", "Notes"] as const;
type Tab = (typeof TABS)[number];
const STAGE_ORDER = ["prospect", "searcher", "operator", "exited_operator"] as const;

const titleCase = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Mirrors the stage-pill tone mapping used on the People table so stage colors stay consistent across the app. */
function stageTone(stage: string): string {
  const display = stage.replaceAll("_", " ");
  if (display.startsWith("exited")) return "exited";
  if (display === "searcher" || display === "operator" || display === "investor") return display;
  return "prospect";
}

/** Short, non-sequential display code — a label only, not a claim of a real external record id. */
function recordCode(id: string) {
  return `PER-${id.replace(/-/g, "").slice(-4).toUpperCase()}`;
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

/** Calendar-day group header for the activity feed: "TODAY" or e.g. "SEP 25". */
function dayLabel(iso: string): string {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = dateOnly ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) : new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === new Date().toDateString()) return "TODAY";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" }).toUpperCase();
}

const INTERACTION_ICON: Record<InteractionType, string> = {
  email: "mail",
  call: "call",
  meeting: "groups",
  note: "note",
  other: "chat_bubble",
};

function Sym({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (
    <span className={`icon-sym ${className ?? ""}`} style={{ fontSize: size }}>
      {name}
    </span>
  );
}

function PersonStagePill({ stage }: { stage: string }) {
  return <StagePill tone={stageTone(stage)}>{titleCase(stage.replace("_operator", " operator"))}</StagePill>;
}

function Section({ title, icon, tag, compact, children }: { title: string; icon: string; tag?: ReactNode; compact?: boolean; children: ReactNode }) {
  return (
    <div className={cx(detail.card, compact && detail.cardCompact)}>
      <div className={detail.cardHead}>
        <Sym name={icon} size={18} className={detail.lifecycleIcon} />
        <h3>{title}</h3>
        {tag}
      </div>
      {children}
    </div>
  );
}

type PhaseStatus = "completed" | "active" | "planned";

/** One entry in the Activity feed: a real, editable interaction or a read-only lifecycle event. */
type FeedItem =
  | { kind: "interaction"; date: string; interaction: Interaction }
  | { kind: "lifecycle"; date: string; dateKnown: boolean; id: string; subtitle: string; actorName: string | null };

function EditableDossierRow({ label, value, placeholder, onSave }: { label: string; value: string | null; placeholder: string; onSave: (value: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- resyncs the draft when the underlying value changes externally (e.g. navigating to a different person)
  useEffect(() => { setDraft(value ?? ""); }, [value]);
  async function handleSave() {
    setSaving(true);
    try {
      await onSave(draft.trim());
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className={detail.dossierRow}>
      <span className={detail.dossierRowLabel}>{label}</span>
      {editing ? (
        <span className={detail.dossierRowEdit}>
          <input value={draft} placeholder={placeholder} autoFocus onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") handleSave(); if (event.key === "Escape") { setDraft(value ?? ""); setEditing(false); } }} />
          <button type="button" className={detail.iconButton} onClick={handleSave} disabled={saving} aria-label={`Save ${label}`}><Sym name="check" size={14} /></button>
          <button type="button" className={detail.iconButton} onClick={() => { setDraft(value ?? ""); setEditing(false); }} disabled={saving} aria-label="Cancel"><Sym name="close" size={14} /></button>
        </span>
      ) : (
        <span className={cx(detail.dossierRowValue, detail.dossierValueEditable)}>
          {value || "—"}
          <button type="button" className={detail.iconButton} onClick={() => setEditing(true)} aria-label={`Edit ${label}`}><Sym name="edit" size={12} /></button>
        </span>
      )}
    </div>
  );
}

function RelationshipCard({ name, typeLabel, relationship, status, since, extraRows, editableRow, onClick }: {
  name: string;
  typeLabel: string;
  relationship: string;
  status: "Active" | "Historical";
  since: string | null;
  extraRows?: { label: string; value: string }[];
  editableRow?: { label: string; value: string | null; placeholder: string; onSave: (value: string) => Promise<void> };
  onClick?: () => void;
}) {
  return (
    <div className={detail.relationshipCard}>
      <div className={detail.relationshipCardHead}>
        {onClick ? (
          <button type="button" className={detail.relationshipCardTitle} onClick={onClick}>{name} <Sym name="arrow_forward" size={13} /></button>
        ) : (
          <span className={detail.relationshipCardTitle}>{name}</span>
        )}
        <span className={detail.relationshipCardType}>{typeLabel}</span>
      </div>
      <div className={detail.dossierRows} style={{ gridTemplateColumns: "1fr" }}>
        <div className={detail.dossierRow}><span className={detail.dossierRowLabel}>Relationship</span><span className={detail.dossierRowValue}>{relationship}</span></div>
        <div className={detail.dossierRow}><span className={detail.dossierRowLabel}>Status</span><span className={detail.dossierRowValue}>{status}</span></div>
        {since && <div className={detail.dossierRow}><span className={detail.dossierRowLabel}>Since</span><span className={detail.dossierRowValue}>{since}</span></div>}
        {extraRows?.map((row) => (
          <div key={row.label} className={detail.dossierRow}><span className={detail.dossierRowLabel}>{row.label}</span><span className={detail.dossierRowValue}>{row.value}</span></div>
        ))}
        {editableRow && <EditableDossierRow {...editableRow} />}
      </div>
    </div>
  );
}

/** `inline` when it sits in the activity feed's header row, `default` in a dossier/timeline row. */
function RowActionMenu({ variant = "default", onEdit, onDelete }: { variant?: "default" | "inline"; onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Dropdown variant={variant} label={<Sym name="more_horiz" size={14} />} open={open} onToggle={() => setOpen((current) => !current)} onDismiss={() => setOpen(false)} menuClassName={detail.activityRowMenu}>
      <button type="button" onClick={() => { setOpen(false); onEdit(); }}><Sym name="edit" size={14} /> Edit</button>
      <MenuItem danger onClick={() => { setOpen(false); onDelete(); }}><Sym name="delete" size={14} /> Delete</MenuItem>
    </Dropdown>
  );
}

function InteractionRow({ interaction, variant = "activity", onEdit, onDelete }: { interaction: Interaction; variant?: "activity" | "note"; onEdit: () => void; onDelete: () => void }) {
  const tone = interaction.interaction_type === "meeting" ? "teal" : interaction.interaction_type === "note" ? "purple" : "gray";
  return (
    <li>
      <span className={cx(detail.activityDot, detail[tone])} />
      <div>
        <div className={detail.activityStreamHead}>
          {variant === "note" ? (
            <b>{interaction.logged_by_name ?? "Unknown"}</b>
          ) : (
            <b style={{ alignItems: "center", display: "inline-flex", gap: 5 }}><Sym name={INTERACTION_ICON[interaction.interaction_type]} size={13} />{titleCase(interaction.interaction_type)}{interaction.organizations.length ? ` · ${interaction.organizations.map((org) => org.name).join(", ")}` : ""}</b>
          )}
          <span className={detail.activityStreamActions}>
            <span>{relativeTime(interaction.occurred_at)}</span>
            <RowActionMenu variant="inline" onEdit={onEdit} onDelete={onDelete} />
          </span>
        </div>
        {variant === "note" && <p className={styles.noteTag}>Internal Note{interaction.organizations.length ? ` · ${interaction.organizations.map((org) => org.name).join(", ")}` : ""}</p>}
        {interaction.summary && <p>{interaction.summary}</p>}
        {variant === "activity" && interaction.logged_by_name && <p>Logged by {interaction.logged_by_name}</p>}
      </div>
    </li>
  );
}

/** One row of the merged Activity feed, with an optional date-group header above it. */
function FeedRow({ item, showHeader, label, onEdit, onDelete }: { item: FeedItem; showHeader: boolean; label: string; onEdit: (interaction: Interaction) => void; onDelete: (interaction: Interaction) => void }) {
  return (
    <>
      {showHeader && <li className={styles.dateHeader}>{label}</li>}
      {item.kind === "interaction" ? (
        <InteractionRow interaction={item.interaction} onEdit={() => onEdit(item.interaction)} onDelete={() => onDelete(item.interaction)} />
      ) : (
        <li className="activity-lifecycle-row">
          <span className={cx(detail.activityDot, detail.gray)} />
          <div>
            <div className={detail.activityStreamHead}>
              <b style={{ alignItems: "center", display: "inline-flex", gap: 5 }}><Sym name="timeline" size={13} /> Lifecycle Event</b>
              <span>{item.dateKnown ? relativeTime(item.date) : "Date unknown"}</span>
            </div>
            <p>{item.subtitle}</p>
            {item.actorName && <p>{item.actorName}</p>}
          </div>
        </li>
      )}
    </>
  );
}

export default function PersonDetail({ person, searchFunds, onBack, onEdit, onRecordLifecycleEvent, onDelete, onOpenSearchFund, onPersonChanged }: { person: PersonRecord; searchFunds: SearchFundRecord[]; onBack: () => void; onEdit: (personId: string) => void; onRecordLifecycleEvent: (personId: string) => void; onDelete: (personId: string) => void; onOpenSearchFund: (organizationId: string) => void; onPersonChanged: (person: PersonRecord) => void }) {
  const workspaceName = useWorkspaceName();
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [interactionsLoaded, setInteractionsLoaded] = useState(false);
  const [employment, setEmployment] = useState<Employment[]>([]);
  const [employmentModal, setEmploymentModal] = useState<{ record?: Employment } | null>(null);
  const [pendingDeleteEmployment, setPendingDeleteEmployment] = useState<Employment | null>(null);
  const [deleteEmploymentError, setDeleteEmploymentError] = useState("");
  const [education, setEducation] = useState<Education[]>([]);
  const [educationModal, setEducationModal] = useState<{ record?: Education } | null>(null);
  const [pendingDeleteEducation, setPendingDeleteEducation] = useState<Education | null>(null);
  const [deleteEducationError, setDeleteEducationError] = useState("");
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [interactionModal, setInteractionModal] = useState<InteractionType | null>(null);
  const [editingInteraction, setEditingInteraction] = useState<Interaction | null>(null);
  const [pendingDeleteInteraction, setPendingDeleteInteraction] = useState<Interaction | null>(null);
  const [deleteInteractionError, setDeleteInteractionError] = useState("");
  const [editingStagePeriod, setEditingStagePeriod] = useState<{ period: LifecyclePeriod; label: string } | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const { isBookmarked, toggleBookmark } = usePersonBookmarks();
  const bookmarked = isBookmarked(person.id);
  // The operating company's industry isn't part of `person` (it lives on the Organization), so a
  // save here can't update the `person` prop the parent owns — this local override just reflects
  // it immediately in this view until the next full people refresh.
  const [sectorOverride, setSectorOverride] = useState<string | null | undefined>(undefined);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the override when the person prop changes, before that person's own data is shown
  useEffect(() => { setSectorOverride(undefined); }, [person.id]);
  async function handleSaveSector(organizationId: string, value: string) {
    const industry = value || null;
    await updateOrganization(organizationId, { industry });
    setSectorOverride(industry);
    showToast("Sector updated.");
  }

  async function confirmDeleteInteraction() {
    if (!pendingDeleteInteraction) return;
    setDeleteInteractionError("");
    try {
      await deleteInteraction(pendingDeleteInteraction.id);
      const wasNote = pendingDeleteInteraction.interaction_type === "note";
      setInteractions((current) => current.filter((item) => item.id !== pendingDeleteInteraction.id));
      setPendingDeleteInteraction(null);
      showToast(wasNote ? "Note deleted." : "Interaction deleted.");
    } catch (error) {
      setDeleteInteractionError(error instanceof Error ? error.message : "Could not delete this entry.");
    }
  }

  async function confirmDeleteEmployment() {
    if (!pendingDeleteEmployment) return;
    setDeleteEmploymentError("");
    try {
      await deleteEmployment(pendingDeleteEmployment.id);
      setEmployment((current) => current.filter((item) => item.id !== pendingDeleteEmployment.id));
      setPendingDeleteEmployment(null);
      showToast("Employment record deleted.");
    } catch (error) {
      setDeleteEmploymentError(error instanceof Error ? error.message : "Could not delete this record.");
    }
  }

  async function confirmDeleteEducation() {
    if (!pendingDeleteEducation) return;
    setDeleteEducationError("");
    try {
      await deleteEducation(pendingDeleteEducation.id);
      setEducation((current) => current.filter((item) => item.id !== pendingDeleteEducation.id));
      setPendingDeleteEducation(null);
      showToast("Education record deleted.");
    } catch (error) {
      setDeleteEducationError(error instanceof Error ? error.message : "Could not delete this record.");
    }
  }

  async function handleCopyLink() {
    const url = `${window.location.origin}${window.location.pathname}?person=${person.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      showToast("Link copied to clipboard.");
      setTimeout(() => setLinkCopied(false), 1500);
    } catch {
      // Clipboard access can be blocked (e.g. no HTTPS/permission).
      showToast("Could not copy the link.", "error");
    }
  }

  function handleToggleBookmark() {
    const wasBookmarked = bookmarked;
    toggleBookmark(person.id);
    showToast(wasBookmarked ? "Bookmark removed." : `${fullName} bookmarked.`);
  }

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the "loaded" flag when the person prop changes, before that person's own fetch resolves
    setInteractionsLoaded(false);
    fetchInteractions(person.id)
      .then((items) => { if (!cancelled) setInteractions(items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setInteractionsLoaded(true); });
    fetchEmployment(person.id).then((items) => { if (!cancelled) setEmployment(items); }).catch(() => undefined);
    fetchEducation(person.id).then((items) => { if (!cancelled) setEducation(items); }).catch(() => undefined);
    fetchTeamMembers().then((items) => { if (!cancelled) setTeamMembers(items); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [person.id]);

  const fullName = `${person.first_name} ${person.last_name}`;
  const initials = fullName.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const stage = person.lifecycle_stage ?? "prospect";
  const stageIndex = STAGE_ORDER.indexOf(stage);

  const prospectPeriod = person.lifecycle.find((period) => period.stage === "prospect");
  const searcherPeriod = person.lifecycle.findLast((period) => period.stage === "searcher");
  const operatorPeriod = person.lifecycle.findLast((period) => period.stage === "operator");
  const exitedPeriod = person.lifecycle.findLast((period) => period.stage === "exited_operator");

  const investorRoles = person.roles.filter((role) => role.role_type === "investor");
  const boardRoles = person.roles.filter((role) => role.role_type === "board_member");
  const otherRoles = person.roles.filter((role) => role.role_type !== "investor" && role.role_type !== "board_member");
  const sideRoleTypes = Array.from(new Set(person.roles.map((role) => role.role_type)));

  const notes = interactions.filter((item) => item.interaction_type === "note");

  // The header/dossier snapshot of last_contact_at can go stale the moment an interaction is
  // logged, edited or deleted in this session; once interactions have loaded, derive it live from
  // that list instead of trusting the prop, so it never needs a refetch to stay correct. Only real
  // outreach counts as contact — matches the backend's own definition (see CONTACT_INTERACTION_TYPES).
  const contactInteractions = interactions.filter((item) => item.interaction_type === "call" || item.interaction_type === "email" || item.interaction_type === "meeting");
  const derivedLastContactAt = interactionsLoaded
    ? (contactInteractions.length ? contactInteractions.reduce((latest, item) => (item.occurred_at > latest ? item.occurred_at : latest), contactInteractions[0].occurred_at) : null)
    : person.last_contact_at;

  const relatedOrganizations = ([
    searcherPeriod?.organization_id && searcherPeriod.organization_name ? { id: searcherPeriod.organization_id, name: searcherPeriod.organization_name } : null,
    operatorPeriod?.organization_id && operatorPeriod.organization_name ? { id: operatorPeriod.organization_id, name: operatorPeriod.organization_name } : null,
    ...person.roles.map((role) => ({ id: role.organization_id, name: role.organization_name })),
  ].filter(Boolean) as { id: string; name: string }[]).filter((org, index, all) => all.findIndex((other) => other.id === org.id) === index);

  const DEGREE_LABEL: Record<Education["degree_type"], string> = { mba: "MBA", undergrad: "Undergraduate", other: "Other" };
  const DEGREE_ORDER: Record<Education["degree_type"], number> = { mba: 0, undergrad: 1, other: 2 };
  const educationEntries = [...education]
    .sort((a, b) => DEGREE_ORDER[a.degree_type] - DEGREE_ORDER[b.degree_type])
    .map((entry) => ({
      id: entry.id,
      record: entry,
      title: entry.school_name ?? "Not on file",
      subtitle: entry.graduation_year ? `${DEGREE_LABEL[entry.degree_type]} · Class of ${entry.graduation_year}` : DEGREE_LABEL[entry.degree_type],
    }));

  const employmentEntries = employment.map((job) => {
    const range = job.starts_on ? `${formatMonthYear(job.starts_on)} – ${job.ends_on ? formatMonthYear(job.ends_on) : "Present"}` : null;
    return { id: job.id, record: job, title: job.employer_name, subtitle: [job.title, range].filter(Boolean).join(" · ") };
  });
  const currentEmployment = employmentEntries[0];
  const headerEducation = educationEntries.find((entry) => entry.record.degree_type === "mba") ?? educationEntries[0];

  // The header's relationship-context line adapts to the stage instead of reserving blank rows:
  // it always shows the core CRM fields (with a placeholder when unknown) plus whatever real
  // organization/lead-source context is on file.
  const currentOrgName = stage === "searcher" ? searcherPeriod?.organization_name
    : stage === "operator" ? operatorPeriod?.organization_name
    : stage === "exited_operator" ? (exitedPeriod?.organization_name ?? operatorPeriod?.organization_name)
    : null;
  const headerContextParts = [
    currentOrgName ?? (stage === "prospect" ? person.lead_source : null),
    titleCase(stage.replace("_operator", " operator")),
    `Lead: ${person.leads?.length ? person.leads.join(", ") : "—"}`,
    `Last Contact: ${derivedLastContactAt ? relativeTime(derivedLastContactAt) : "—"}`,
  ].filter(Boolean) as string[];

  function phaseStatus(index: number): PhaseStatus {
    if (index < stageIndex) return "completed";
    if (index === stageIndex) return "active";
    return "planned";
  }

  // Only dates that are on file are shown: a missing start reads "unknown", never the time the
  // record happened to be created.
  function stageDateLabel(period: LifecyclePeriod | undefined): string | null {
    if (!period) return null;
    const started = formatMonthYear(period.started_on);
    const ended = formatMonthYear(period.ended_on);
    const startText = started ? `Started ${started}` : "Start date unknown";
    return ended ? `${startText} – Ended ${ended}` : startText;
  }

  // Compact ETA Journey timeline: one entry per lifecycle phase, with only the facts that are
  // actually on file — never invented. A stage only reads "Not reached"/"Future" when no period
  // for it exists at all; if a period exists (current or historical), its real dates are shown.
  const journeyStages: { key: string; label: string; status: PhaseStatus; date: string | null; notReachedLabel: string; meta: string[]; period: LifecyclePeriod | undefined }[] = [
    {
      key: "prospect",
      period: prospectPeriod,
      label: "Prospect",
      status: phaseStatus(0),
      date: stageDateLabel(prospectPeriod),
      notReachedLabel: "Not reached",
      meta: [prospectPeriod?.prospect_score != null ? `Score: ${prospectPeriod.prospect_score}` : null, person.lead_source].filter(Boolean) as string[],
    },
    {
      key: "searcher",
      period: searcherPeriod,
      label: "Searcher",
      status: phaseStatus(1),
      date: stageDateLabel(searcherPeriod),
      notReachedLabel: "Not reached",
      meta: [searcherPeriod?.organization_name].filter(Boolean) as string[],
    },
    {
      key: "operator",
      period: operatorPeriod,
      label: "Operator",
      status: phaseStatus(2),
      date: stageDateLabel(operatorPeriod),
      notReachedLabel: "Not reached",
      meta: [operatorPeriod?.organization_name, stage === "operator" ? currentEmployment?.title?.split(" · ")[0] : null].filter(Boolean) as string[],
    },
    {
      key: "exited",
      period: exitedPeriod,
      label: "Exited",
      status: exitedPeriod ? "completed" : phaseStatus(3),
      date: stageDateLabel(exitedPeriod),
      notReachedLabel: "Future",
      meta: [exitedPeriod?.organization_name].filter(Boolean) as string[],
    },
  ];

  // ETA Profile summary card adapts to the current stage instead of showing every field forever.
  const etaProfileFields: { label: string; value: ReactNode }[] = (() => {
    const current: { label: string; value: ReactNode } = { label: "Current Stage", value: <PersonStagePill stage={stage} /> };
    if (stage === "searcher") {
      return [
        current,
        { label: "Search Fund", value: searcherPeriod?.organization_name ?? "Not on file" },
        { label: "Search Started", value: searcherPeriod?.started_on ? formatMonthYear(searcherPeriod.started_on) : "Not on file" },
        { label: "Country", value: person.country ?? "Not on file" },
      ];
    }
    if (stage === "operator") {
      return [
        current,
        { label: "Operating Company", value: operatorPeriod?.organization_name ?? "Not on file" },
        { label: "Title", value: currentEmployment?.title?.split(" · ")[0] ?? "Not on file" },
        { label: "Country", value: person.country ?? "Not on file" },
      ];
    }
    if (stage === "exited_operator") {
      return [
        current,
        { label: "Former Operating Company", value: exitedPeriod?.organization_name ?? operatorPeriod?.organization_name ?? "Not on file" },
        { label: "Exit Date", value: exitedPeriod?.started_on ? formatMonthYear(exitedPeriod.started_on) : "Not on file" },
        { label: "Country", value: person.country ?? "Not on file" },
      ];
    }
    return [
      current,
      { label: "Prospect Score", value: prospectPeriod?.prospect_score != null ? <span className={styles.scoreChip}>{prospectPeriod.prospect_score}</span> : "Not on file" },
      { label: "Lead Source", value: person.lead_source ?? "Not on file" },
      { label: "Country", value: person.country ?? "Not on file" },
    ];
  })();

  const relationshipFields: { label: string; value: ReactNode }[] = [
    { label: "Leads", value: person.leads?.length ? person.leads.join(", ") : "Not on file" },
    { label: "Last Contact", value: derivedLastContactAt ? relativeTime(derivedLastContactAt) : "Not on file" },
    ...(person.backed_by_home_firm || stage !== "prospect"
      ? [{ label: firmLabel(workspaceName, "Backed"), value: person.backed_by_home_firm ? <span className={cx(styles.value, styles.teal)}><Sym name="check" size={12} /> Yes</span> : "No" as ReactNode }]
      : []),
  ];

  const hasAnyRelationship = Boolean(searcherPeriod?.organization_name) || Boolean(operatorPeriod?.organization_name) || boardRoles.length > 0 || investorRoles.length > 0 || otherRoles.length > 0;

  // Activity feed = real interactions plus synthetic, read-only lifecycle-transition entries —
  // the chronological story of the relationship, not just manually logged interactions.
  const sortedLifecycle = [...person.lifecycle].sort((a, b) => a.sequence - b.sequence);
  const lifecycleFeedItems: FeedItem[] = sortedLifecycle.slice(1).map((period, index): FeedItem => {
    const previous = sortedLifecycle[index];
    const transition = `${titleCase(previous.stage.replace("_operator", " operator"))} → ${titleCase(period.stage.replace("_operator", " operator"))}`;
    const orgNote = period.organization_name ? `Linked ${period.organization_name}` : null;
    return { kind: "lifecycle", date: period.started_on ?? period.created_at, dateKnown: period.started_on !== null, id: period.id, subtitle: [transition, orgNote].filter(Boolean).join(" · "), actorName: period.created_by_name };
  });
  const activityFeed: FeedItem[] = [
    ...interactions.map((item): FeedItem => ({ kind: "interaction", date: item.occurred_at, interaction: item })),
    ...lifecycleFeedItems,
  ].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className={detail.page}>
      <div className={detail.topbar}>
        <div className={detail.topbarLeft}>
          <a onClick={onBack} style={{ alignItems: "center", color: "var(--purple)", cursor: "pointer", display: "inline-flex", gap: 4 }}><Sym name="group" size={14} /> People</a>
          <span className="text-outline-variant">/</span>
          <b style={{ color: "var(--ink)", fontWeight: 600 }}>{fullName}</b>
          <span className={detail.breadcrumbCode}>{recordCode(person.id)}</span>
          <span className={styles.metaDot} />
          <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="schedule" size={13} /> Added {relativeTime(person.created_at)}</span>
        </div>
        <div className={detail.topbarRight}>
          <button type="button" className={cx(detail.iconButton, bookmarked && detail.active)} title={bookmarked ? "Remove bookmark" : "Bookmark person"} aria-label={bookmarked ? "Remove bookmark" : "Bookmark person"} aria-pressed={bookmarked} onClick={handleToggleBookmark}>
            <Sym name={bookmarked ? "bookmark" : "bookmark_border"} size={17} />
          </button>
          <Dropdown
            label={<Sym name="share" size={17} />}
            open={shareMenuOpen}
            onToggle={() => setShareMenuOpen((current) => !current)}
            onDismiss={() => setShareMenuOpen(false)}
            menuClassName={detail.moreMenu}
          >
            <button type="button" onClick={handleCopyLink} aria-label="Copy link to this person">
              <Sym name="link" size={15} /> {linkCopied ? "Copied!" : "Copy Link"}
            </button>
          </Dropdown>
        </div>
      </div>

      <div className={detail.header}>
        <div className={detail.titleRow}>
          <span className={styles.avatar}>{initials}</span>
          <div>
            <div className={detail.titleRow} style={{ marginBottom: 4 }}>
              <h1>{fullName}</h1>
              <PersonStagePill stage={stage} />
              {sideRoleTypes.map((type) => <span key={type} className={detail.pill}>{titleCase(type)}</span>)}
              {person.backed_by_home_firm && <span className={styles.backedBadge}><Sym name="stars" size={13} /> {firmLabel(workspaceName, "Backed")}</span>}
            </div>
            <div className={cx(detail.metaRow, detail.metaRowPrimary)}>
              {headerContextParts.join(" · ")}
            </div>
            <div className={detail.metaRow}>
              {person.email && <a className="linkedin-link" style={{ alignItems: "center", display: "inline-flex", gap: 4 }} href={`mailto:${person.email}`}><Sym name="mail" size={13} />{person.email}</a>}
              {person.linkedin_url && <span className={styles.metaDot} />}
              {person.linkedin_url && <a className="linkedin-link" style={{ alignItems: "center", display: "inline-flex", gap: 4 }} href={person.linkedin_url} target="_blank" rel="noreferrer"><Sym name="link" size={13} />{person.linkedin_url.replace(/^https?:\/\//, "")}</a>}
              {person.phone && <span className={styles.metaDot} />}
              {person.phone && <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="call" size={13} />{person.phone}</span>}
              {person.country && <span className={styles.metaDot} />}
              {person.country && <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="location_on" size={13} />{person.country}</span>}
              {headerEducation && <span className={styles.metaDot} />}
              {headerEducation && <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="menu_book" size={13} />{headerEducation.title}{headerEducation.record.graduation_year ? ` '${String(headerEducation.record.graduation_year).slice(-2)}` : ""}</span>}
            </div>
          </div>
        </div>
        <div className={detail.actions}>
          <button type="button" className="light-action" onClick={() => onRecordLifecycleEvent(person.id)}><Sym name="timeline" size={15} /> Update Stage</button>
          <button type="button" className="light-action" onClick={() => setInteractionModal("call")}><Sym name="phone_in_talk" size={15} /> Log Interaction</button>
          <button type="button" className="light-action" onClick={() => setInteractionModal("note")}><Sym name="note_add" size={15} /> Add Note</button>
          <button type="button" className="dark-action" onClick={() => onEdit(person.id)}><Sym name="edit" size={15} /> Edit</button>
          <Dropdown
            variant="subtle"
            label={<Sym name="more_horiz" size={16} />}
            open={moreMenuOpen}
            onToggle={() => setMoreMenuOpen((current) => !current)}
            onDismiss={() => setMoreMenuOpen(false)}
            menuClassName={detail.moreMenu}
          >
            <MenuItem danger onClick={() => { setMoreMenuOpen(false); onDelete(person.id); }}>
              <Sym name="delete" size={15} /> Delete Person
            </MenuItem>
          </Dropdown>
        </div>
        <div className={detail.tabs}>
          {TABS.map((tab) => {
            const counts: Partial<Record<Tab, number>> = {
              Activity: activityFeed.length,
              Relationships: (searcherPeriod?.organization_name ? 1 : 0) + (operatorPeriod?.organization_name ? 1 : 0) + person.roles.length,
              Investments: investorRoles.length,
              Notes: notes.length,
            };
            return (
              <button type="button" key={tab} className={activeTab === tab ? detail.selected : undefined} onClick={() => setActiveTab(tab)}>
                {tab}
                {tab !== "Overview" && <span>{counts[tab] ?? 0}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === "Activity" && (
        <div className={detail.card}>
          {activityFeed.length ? (
            <ul className={detail.activityStream}>
              {activityFeed.map((item, index) => {
                const label = dayLabel(item.date);
                const showHeader = index === 0 || label !== dayLabel(activityFeed[index - 1].date);
                return (
                  <FeedRow key={item.kind === "interaction" ? item.interaction.id : item.id} item={item} showHeader={showHeader} label={label} onEdit={(interaction) => setEditingInteraction(interaction)} onDelete={(interaction) => setPendingDeleteInteraction(interaction)} />
                );
              })}
            </ul>
          ) : (
            <div className={detail.emptyState}>
              <p className={detail.emptyTitle}>No activity yet</p>
              <p className={detail.emptyBody}>Calls, meetings, lifecycle events, notes, and other relationship activity will appear here.</p>
              <button type="button" className="dark-action" onClick={() => setInteractionModal("call")}><Sym name="phone_in_talk" size={15} /> Log Interaction</button>
            </div>
          )}
        </div>
      )}
      {activeTab === "Notes" && (
        <div className={detail.card}>
          {notes.length ? (
            <ul className={detail.activityStream}>{notes.map((item) => <InteractionRow key={item.id} interaction={item} variant="note" onEdit={() => setEditingInteraction(item)} onDelete={() => setPendingDeleteInteraction(item)} />)}</ul>
          ) : (
            <div className={detail.emptyState}>
              <p className={detail.emptyTitle}>No notes yet</p>
              <p className={detail.emptyBody}>Capture internal context about this relationship.</p>
              <button type="button" className="dark-action" onClick={() => setInteractionModal("note")}><Sym name="note_add" size={15} /> Add Note</button>
            </div>
          )}
        </div>
      )}
      {activeTab === "Relationships" && (
        <div className={detail.card}>
          {hasAnyRelationship ? (
            <div className={detail.relationshipGroups}>
              {searcherPeriod?.organization_name && (
                <div className={detail.relationshipGroup}>
                  <span className={detail.dossierLabel}>Search Funds</span>
                  <RelationshipCard
                    name={searcherPeriod.organization_name}
                    typeLabel="Search Fund"
                    relationship="Searcher"
                    status={searcherPeriod.ended_on ? "Historical" : "Active"}
                    since={searcherPeriod.started_on ? formatMonthYear(searcherPeriod.started_on) : null}
                    extraRows={(() => {
                      const fund = searchFunds.find((item) => item.organization_id === searcherPeriod.organization_id);
                      return fund ? [{ label: "Fund Stage", value: FUND_PHASE_LABEL[fund.phase] }] : [];
                    })()}
                    onClick={searcherPeriod.organization_id ? () => onOpenSearchFund(searcherPeriod.organization_id as string) : undefined}
                  />
                </div>
              )}
              {operatorPeriod?.organization_name && (
                <div className={detail.relationshipGroup}>
                  <span className={detail.dossierLabel}>Operating Companies</span>
                  <RelationshipCard
                    name={operatorPeriod.organization_name}
                    typeLabel="Operating Company"
                    relationship={currentEmployment?.title ? `Operator / ${currentEmployment.title.split(" · ")[0]}` : "Operator"}
                    status={operatorPeriod.ended_on ? "Historical" : "Active"}
                    since={operatorPeriod.started_on ? formatMonthYear(operatorPeriod.started_on) : null}
                    editableRow={operatorPeriod.organization_id ? {
                      label: "Sector",
                      value: sectorOverride !== undefined ? sectorOverride : operatorPeriod.organization_industry,
                      placeholder: "e.g. Building Services",
                      onSave: (value) => handleSaveSector(operatorPeriod.organization_id as string, value),
                    } : undefined}
                  />
                </div>
              )}
              {boardRoles.length > 0 && (
                <div className={detail.relationshipGroup}>
                  <span className={detail.dossierLabel}>Board Memberships</span>
                  <ul className={styles.timelineList}>
                    {boardRoles.map((role) => (
                      <li key={role.organization_id} className={cx(styles.timelineItem, styles.accent)}>
                        <div className={styles.timelineTitle}>{role.organization_name}</div>
                        <div className={styles.timelineSubtitle}>{role.title ?? "Director"}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {investorRoles.length > 0 && (
                <div className={detail.relationshipGroup}>
                  <span className={detail.dossierLabel}>Investor Affiliations</span>
                  <ul className={styles.timelineList}>
                    {investorRoles.map((role) => (
                      <li key={role.organization_id} className={cx(styles.timelineItem, styles.accent)}>
                        <div className={styles.timelineTitle}>{role.organization_name}</div>
                        <div className={styles.timelineSubtitle}>{role.title ?? "Investor"}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {otherRoles.length > 0 && (
                <div className={detail.relationshipGroup}>
                  <span className={detail.dossierLabel}>Other Affiliations</span>
                  <ul className={styles.timelineList}>
                    {otherRoles.map((role) => (
                      <li key={`${role.organization_id}-${role.role_type}`} className={cx(styles.timelineItem, styles.accent)}>
                        <div className={styles.timelineTitle}>{role.organization_name}</div>
                        <div className={styles.timelineSubtitle}>{[titleCase(role.role_type), role.title].filter(Boolean).join(" · ")}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className={detail.emptyState}>
              <p className={detail.emptyTitle}>No relationships on file</p>
              <p className={detail.emptyBody}>Connect this person to a Search Fund, Operating Company, investor organization, or board.</p>
            </div>
          )}
        </div>
      )}
      {activeTab === "Investments" && (
        <div className={detail.card}>
          {investorRoles.length ? (
            <ul className={styles.timelineList}>
              {investorRoles.map((role) => (
                <li key={role.organization_id} className={cx(styles.timelineItem, styles.accent)}>
                  <div className={styles.timelineTitle}>{role.organization_name}</div>
                  <div className={styles.timelineSubtitle}>{role.title ?? "Investor"}</div>
                </li>
              ))}
            </ul>
          ) : (
            <div className={detail.emptyState}>
              <p className={detail.emptyTitle}>No investments associated with this person.</p>
              <p className={detail.emptyBody}>Investment relationships will appear here when applicable.</p>
            </div>
          )}
        </div>
      )}

      {activeTab === "Overview" && (
        <>
          <div className={detail.lifecycleCard}>
            <div className={detail.lifecycleHead} style={{ justifyContent: "space-between" }}>
              <div style={{ alignItems: "center", display: "flex", gap: 8 }}><Sym name="route" size={17} className={detail.lifecycleIcon} /><span className={detail.cardLabel}>ETA Journey</span></div>
              <div className={detail.lifecycleLegend}>
                <span><i className={detail.completed} /> Completed</span>
                <span><i className={detail.active} /> Active</span>
                <span><i className={detail.future} /> Future</span>
              </div>
            </div>
            <div className={detail.etaTimeline}>
              {journeyStages.map((item, index) => (
                <div key={item.key} className={cx(detail.etaStage, detail[item.status])}>
                  <div className={detail.etaStageNode}>
                    <span className={detail.etaDot} />
                    {index < journeyStages.length - 1 && <span className={detail.etaConnector} />}
                  </div>
                  <div className={detail.etaStageLabel}>
                    {item.label}
                    {item.status === "active" && <span className={detail.etaCurrentTag}>Current</span>}
                  </div>
                  <div className={detail.etaStageDate}>{item.date ?? item.notReachedLabel}</div>
                  {item.meta.length > 0 && <div className={detail.etaStageMeta}>{item.meta.join(" · ")}</div>}
                  {item.period && <div className={detail.etaStageAction}><button type="button" className="link-button" onClick={() => setEditingStagePeriod({ period: item.period as LifecyclePeriod, label: item.label })}>Edit dates</button></div>}
                </div>
              ))}
            </div>
          </div>

          <div className={cx(detail.summaryGrid, detail.two)}>
            <Section title="ETA Profile" icon="badge">
              <div className={detail.dossierRows} style={{ gridTemplateColumns: "1fr" }}>
                {etaProfileFields.map((field) => (
                  <div key={field.label} className={detail.dossierRow}>
                    <span className={detail.dossierRowLabel}>{field.label}</span>
                    <span className={detail.dossierRowValue}>{field.value}</span>
                  </div>
                ))}
              </div>
            </Section>
            <Section title="Relationship" icon="handshake">
              <div className={detail.dossierRows} style={{ gridTemplateColumns: "1fr" }}>
                {relationshipFields.map((field) => (
                  <div key={field.label} className={detail.dossierRow}>
                    <span className={detail.dossierRowLabel}>{field.label}</span>
                    <span className={detail.dossierRowValue}>{field.value}</span>
                  </div>
                ))}
              </div>
            </Section>
          </div>

          <Section title="Background" icon="school">
            <div className={styles.backgroundColumns}>
              <div>
                <span className={detail.dossierLabel}>Education</span>
                {educationEntries.length ? (
                  <div className={detail.dossierRows} style={{ gridTemplateColumns: "1fr", marginTop: 8 }}>
                    {educationEntries.map((entry) => (
                      <div key={entry.id} className={detail.dossierRow}>
                        <span className={detail.dossierRowLabel}>{entry.subtitle || "Education"}</span>
                        <span className={detail.dossierRowValue} style={{ alignItems: "center", display: "flex", gap: 6, justifyContent: "flex-end" }}>
                          {entry.title}
                          <RowActionMenu onEdit={() => setEducationModal({ record: entry.record })} onDelete={() => setPendingDeleteEducation(entry.record)} />
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={styles.subtext}>Not on file</p>
                )}
                <button type="button" className={styles.sectionLink} style={{ marginTop: 8 }} onClick={() => setEducationModal({})}>+ Add Education</button>
              </div>
              <div>
                <span className={detail.dossierLabel}>Employment History</span>
                {employmentEntries.length ? (
                  <ul className={styles.timelineList} style={{ marginTop: 8 }}>
                    {employmentEntries.map((entry, index) => (
                      <li key={entry.id} className={cx(styles.timelineItem, index === 0 ? styles.accent : styles.muted)} style={{ alignItems: "center", display: "flex", justifyContent: "space-between" }}>
                        <div>
                          <div className={styles.timelineTitle}>{entry.title}</div>
                          <div className={styles.timelineSubtitle}>{entry.subtitle}</div>
                        </div>
                        <RowActionMenu onEdit={() => setEmploymentModal({ record: entry.record })} onDelete={() => setPendingDeleteEmployment(entry.record)} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.subtext}>Not on file</p>
                )}
                <button type="button" className={styles.sectionLink} style={{ marginTop: 8 }} onClick={() => setEmploymentModal({})}>+ Add Employment</button>
              </div>
            </div>
          </Section>

          <Section title="Recent Activity" icon="history" compact tag={activityFeed.length > 0 ? <button type="button" className={styles.sectionLink} onClick={() => setActiveTab("Activity")}>View all →</button> : undefined}>
            {activityFeed.length ? (
              <ul className={detail.activityStream}>
                {activityFeed.slice(0, 5).map((item) => (
                  <FeedRow key={item.kind === "interaction" ? item.interaction.id : item.id} item={item} showHeader={false} label="" onEdit={(interaction) => setEditingInteraction(interaction)} onDelete={(interaction) => setPendingDeleteInteraction(interaction)} />
                ))}
              </ul>
            ) : (
              <div className={cx(detail.emptyState, detail.emptyStateInline)}>
                <p className={detail.emptyBody}>No activity yet. Calls, meetings, lifecycle events, notes, and other relationship activity will appear here.</p>
                <button type="button" className="light-action" onClick={() => setInteractionModal("call")}><Sym name="phone_in_talk" size={14} /> Log Interaction</button>
              </div>
            )}
          </Section>

          <Section title="Recent Notes" icon="note" compact tag={notes.length > 0 ? <button type="button" className={styles.sectionLink} onClick={() => setActiveTab("Notes")}>View all →</button> : undefined}>
            {notes.length ? (
              <ul className={detail.activityStream}>
                {notes.slice(0, 3).map((item) => <InteractionRow key={item.id} interaction={item} variant="note" onEdit={() => setEditingInteraction(item)} onDelete={() => setPendingDeleteInteraction(item)} />)}
              </ul>
            ) : (
              <div className={cx(detail.emptyState, detail.emptyStateInline)}>
                <p className={detail.emptyBody}>No notes yet. Capture internal context about this relationship.</p>
                <button type="button" className="light-action" onClick={() => setInteractionModal("note")}><Sym name="note_add" size={14} /> Add Note</button>
              </div>
            )}
          </Section>
        </>
      )}
      {editingStagePeriod && (
        <EditStageDatesModal
          personId={person.id}
          stageLabel={editingStagePeriod.label}
          period={editingStagePeriod.period}
          onClose={() => setEditingStagePeriod(null)}
          onSaved={(updated) => { onPersonChanged(updated); showToast("Stage dates updated."); }}
        />
      )}
      {interactionModal && (
        <LogInteractionModal
          personId={person.id}
          initialType={interactionModal}
          relatedOrganizations={relatedOrganizations}
          teamMembers={teamMembers}
          onClose={() => setInteractionModal(null)}
          onLogged={(interaction) => setInteractions((current) => [interaction, ...current].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)))}
        />
      )}
      {editingInteraction && (
        <LogInteractionModal
          personId={person.id}
          interaction={editingInteraction}
          relatedOrganizations={relatedOrganizations}
          teamMembers={teamMembers}
          onClose={() => setEditingInteraction(null)}
          onLogged={(saved) => setInteractions((current) => current.map((item) => (item.id === saved.id ? saved : item)).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)))}
        />
      )}
      {pendingDeleteInteraction && (
        <ConfirmDialog error={deleteInteractionError} onCancel={() => setPendingDeleteInteraction(null)} onConfirm={confirmDeleteInteraction}>
          Delete this {pendingDeleteInteraction.interaction_type === "note" ? "note" : "logged interaction"}? This cannot be undone.
        </ConfirmDialog>
      )}
      {employmentModal && (
        <EmploymentModal
          personId={person.id}
          employment={employmentModal.record}
          onClose={() => setEmploymentModal(null)}
          onSaved={(job) => {
            setEmployment((current) => (current.some((item) => item.id === job.id) ? current.map((item) => (item.id === job.id ? job : item)) : [job, ...current]));
            showToast(employmentModal.record ? "Employment record updated." : "Employment added.");
          }}
        />
      )}
      {pendingDeleteEmployment && (
        <ConfirmDialog error={deleteEmploymentError} onCancel={() => setPendingDeleteEmployment(null)} onConfirm={confirmDeleteEmployment}>
          Delete {pendingDeleteEmployment.employer_name} from {fullName}&rsquo;s employment history? This cannot be undone.
        </ConfirmDialog>
      )}
      {educationModal && (
        <EducationModal
          personId={person.id}
          education={educationModal.record}
          onClose={() => setEducationModal(null)}
          onSaved={(saved) => {
            setEducation((current) => (current.some((item) => item.id === saved.id) ? current.map((item) => (item.id === saved.id ? saved : item)) : [...current, saved]));
            showToast(educationModal.record ? "Education record updated." : "Education added.");
          }}
        />
      )}
      {pendingDeleteEducation && (
        <ConfirmDialog error={deleteEducationError} onCancel={() => setPendingDeleteEducation(null)} onConfirm={confirmDeleteEducation}>
          Delete this education record from {fullName}&rsquo;s profile? This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
