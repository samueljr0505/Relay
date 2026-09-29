"use client";

import { ReactNode, useEffect, useState } from "react";

import Dropdown from "@/components/dropdown";
import LogInteractionModal from "@/components/log-interaction-modal";
import { deleteInteraction, fetchEmployment, fetchInteractions, fetchTeamMembers } from "@/features/people/api";
import { Employment, Interaction, InteractionType, PersonRecord, TeamMember } from "@/features/people/types";
import { usePersonBookmarks } from "@/features/people/view-preferences";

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

function monthsBetween(start: string | null, end: string | null): string | null {
  if (!start) return null;
  const startDate = new Date(start);
  const endDate = end ? new Date(end) : new Date();
  if (Number.isNaN(startDate.getTime())) return null;
  const months = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24 * 30)));
  return `${months} Month${months === 1 ? "" : "s"}`;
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

function StagePill({ stage }: { stage: string }) {
  return (
    <span className={`stage-pill ${stageTone(stage)}`}>
      <i />
      {titleCase(stage.replace("_operator", " operator"))}
    </span>
  );
}

function Section({ title, icon, tag, children }: { title: string; icon: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <div className="detail-card">
      <div className="detail-card-head">
        <Sym name={icon} size={18} className="lifecycle-icon" />
        <h3>{title}</h3>
        {tag}
      </div>
      {children}
    </div>
  );
}

type PhaseStatus = "completed" | "active" | "planned";

function PhaseBadge({ status }: { status: PhaseStatus }) {
  if (status === "completed") return <span className="lifecycle-phase-badge completed"><Sym name="check_circle" size={12} /> Completed</span>;
  if (status === "active") return <span className="lifecycle-phase-badge active">Active</span>;
  return <span className="lifecycle-phase-badge planned">Planned</span>;
}

function InteractionRow({ interaction, onEdit, onDelete }: { interaction: Interaction; onEdit: () => void; onDelete: () => void }) {
  const tone = interaction.interaction_type === "meeting" ? "teal" : interaction.interaction_type === "note" ? "purple" : "gray";
  return (
    <li>
      <span className={`activity-dot ${tone}`} />
      <div>
        <div className="activity-stream-head">
          <b style={{ alignItems: "center", display: "inline-flex", gap: 5 }}><Sym name={INTERACTION_ICON[interaction.interaction_type]} size={13} />{titleCase(interaction.interaction_type)}{interaction.organization_name ? ` · ${interaction.organization_name}` : ""}</b>
          <span className="activity-stream-actions">
            <span>{relativeTime(interaction.occurred_at)}</span>
            <button type="button" className="activity-row-action" onClick={onEdit} aria-label="Edit entry"><Sym name="edit" size={13} /></button>
            <button type="button" className="activity-row-action danger" onClick={onDelete} aria-label="Delete entry"><Sym name="delete" size={13} /></button>
          </span>
        </div>
        {interaction.summary && <p>{interaction.summary}</p>}
        {interaction.logged_by_name && <p>Logged by {interaction.logged_by_name}</p>}
      </div>
    </li>
  );
}

export default function PersonDetail({ person, onBack, onEdit, onRecordLifecycleEvent, onDelete }: { person: PersonRecord; onBack: () => void; onEdit: (personId: string) => void; onRecordLifecycleEvent: (personId: string) => void; onDelete: (personId: string) => void }) {
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [employment, setEmployment] = useState<Employment[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [interactionModal, setInteractionModal] = useState<InteractionType | null>(null);
  const [editingInteraction, setEditingInteraction] = useState<Interaction | null>(null);
  const [pendingDeleteInteraction, setPendingDeleteInteraction] = useState<Interaction | null>(null);
  const [deleteInteractionError, setDeleteInteractionError] = useState("");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const { isBookmarked, toggleBookmark } = usePersonBookmarks();
  const bookmarked = isBookmarked(person.id);

  async function confirmDeleteInteraction() {
    if (!pendingDeleteInteraction) return;
    setDeleteInteractionError("");
    try {
      await deleteInteraction(pendingDeleteInteraction.id);
      setInteractions((current) => current.filter((item) => item.id !== pendingDeleteInteraction.id));
      setPendingDeleteInteraction(null);
    } catch (error) {
      setDeleteInteractionError(error instanceof Error ? error.message : "Could not delete this entry.");
    }
  }

  async function handleCopyLink() {
    const url = `${window.location.origin}${window.location.pathname}?person=${person.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1500);
    } catch {
      // Clipboard access can be blocked (e.g. no HTTPS/permission); nothing more to do here.
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetchInteractions(person.id).then((items) => { if (!cancelled) setInteractions(items); }).catch(() => undefined);
    fetchEmployment(person.id).then((items) => { if (!cancelled) setEmployment(items); }).catch(() => undefined);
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
  const sideRoleTypes = Array.from(new Set(person.roles.map((role) => role.role_type)));
  const rolesLabel = [titleCase(stage.replace("_operator", " operator")), ...sideRoleTypes.map(titleCase)].join(", ");

  const notes = interactions.filter((item) => item.interaction_type === "note");

  const relatedOrganizations = ([
    searcherPeriod?.organization_id && searcherPeriod.organization_name ? { id: searcherPeriod.organization_id, name: searcherPeriod.organization_name } : null,
    operatorPeriod?.organization_id && operatorPeriod.organization_name ? { id: operatorPeriod.organization_id, name: operatorPeriod.organization_name } : null,
    ...person.roles.map((role) => ({ id: role.organization_id, name: role.organization_name })),
  ].filter(Boolean) as { id: string; name: string }[]).filter((org, index, all) => all.findIndex((other) => other.id === org.id) === index);

  const dossier: { label: string; value: ReactNode }[] = [
    { label: "Full Name", value: fullName },
    { label: "Email", value: person.email ? <a className="linkedin-link" href={`mailto:${person.email}`}>{person.email}</a> : "Not on file" },
    { label: "LinkedIn", value: person.linkedin_url ? <a className="linkedin-link" href={person.linkedin_url} target="_blank" rel="noreferrer">{person.linkedin_url.replace(/^https?:\/\//, "")} ↗</a> : "Not on file" },
    { label: "ETA Lifecycle Stage", value: <StagePill stage={stage} /> },
    { label: "Roles", value: rolesLabel },
    { label: "Country", value: person.country ?? "Not on file" },
    { label: "Prospect Score", value: prospectPeriod?.prospect_score == null ? "Not on file" : <span className="dossier-score-chip">{prospectPeriod.prospect_score}</span> },
    { label: "MBA School", value: person.mba_school ?? "Not on file" },
    { label: "MBA Graduation Year", value: person.graduation_year ?? "Not on file" },
    { label: "Undergrad School", value: person.undergrad_school ?? "Not on file" },
    { label: "Lead Source", value: person.lead_source ?? "Not on file" },
    { label: "Endurance Lead(s)", value: person.endurance_leads?.length ? person.endurance_leads.join(", ") : "Not on file" },
    { label: "Last Contact Date", value: person.last_contact_at ? relativeTime(person.last_contact_at) : "Not on file" },
    { label: "Endurance Backed", value: person.endurance_backed ? <span className="dossier-value teal"><Sym name="check" size={12} /> Yes</span> : "No" },
  ];

  const linkedBoxes: { label: string; icon?: string; badge?: string; content: ReactNode }[] = [
    { label: "Search Fund", badge: "SF", content: searcherPeriod?.organization_name ? <a className="lifecycle-org-link" style={{ fontSize: 13 }} href="#">{searcherPeriod.organization_name}</a> : <span className="detail-subtext">Not on file</span> },
    { label: "Operating Company", icon: "domain", content: operatorPeriod?.organization_name ? <a className="lifecycle-org-link" style={{ fontSize: 13 }} href="#">{operatorPeriod.organization_name}</a> : <span className="detail-subtext">Not on file</span> },
    {
      label: "Board Memberships",
      icon: "gavel",
      content: boardRoles.length ? (
        <ul className="plain-list" style={{ fontWeight: 400, fontSize: 13 }}>
          {boardRoles.map((role) => <li key={role.organization_id}>{role.organization_name}</li>)}
        </ul>
      ) : (
        <span className="detail-subtext">Not on file</span>
      ),
    },
    {
      label: "Investor Affiliations",
      content: investorRoles.length ? (
        <ul className="plain-list" style={{ fontWeight: 400, fontSize: 13 }}>
          {investorRoles.map((role, index) => (
            <li key={role.organization_id} style={{ alignItems: "center", display: "flex", gap: 6 }}>
              <span className="detail-meta-dot" style={{ background: index === 0 ? "var(--purple)" : "var(--outline)", height: 6, opacity: 1, width: 6 }} />
              {role.organization_name}
            </li>
          ))}
        </ul>
      ) : (
        <span className="detail-subtext">Not on file</span>
      ),
    },
  ];
  const connectedCount = [searcherPeriod?.organization_name, operatorPeriod?.organization_name, boardRoles.length > 0, investorRoles.length > 0].filter(Boolean).length;

  const educationEntries = [
    person.mba_school && { title: person.mba_school, subtitle: person.graduation_year ? `MBA · Class of ${person.graduation_year}` : "MBA" },
    person.undergrad_school && { title: person.undergrad_school, subtitle: "" },
  ].filter(Boolean) as { title: string; subtitle: string }[];

  const employmentEntries = employment.map((job) => {
    const range = job.starts_on ? `${formatMonthYear(job.starts_on)} – ${job.ends_on ? formatMonthYear(job.ends_on) : "Present"}` : null;
    return { title: job.employer_name, subtitle: [job.title, range].filter(Boolean).join(" · ") };
  });

  function phaseStatus(index: number): PhaseStatus {
    if (index < stageIndex) return "completed";
    if (index === stageIndex) return "active";
    return "planned";
  }

  function periodFooter(period: { organization_name: string | null; started_on: string | null; ended_on: string | null } | undefined, index: number, title: string | null) {
    const status = phaseStatus(index);
    const left = period?.started_on ? `${formatMonthYear(period.started_on)} – ${period.ended_on ? formatMonthYear(period.ended_on) : "Present"}` : period ? "Not on file" : "Not yet reached";
    const right = !period ? "Not yet reached" : status === "active" ? (title ? `Active ${title}` : "Active") : (monthsBetween(period.started_on, period.ended_on) ?? "Not on file");
    return { left, right };
  }

  const currentEmployment = employmentEntries[0];
  const searcherFooter = periodFooter(searcherPeriod, 1, currentEmployment?.title?.split(" · ")[0] ?? null);
  const operatorFooter = periodFooter(operatorPeriod, 2, stage === "operator" ? (employmentEntries.find((entry) => entry.title === operatorPeriod?.organization_name)?.subtitle.split(" · ")[0] ?? null) : null);

  return (
    <div className="fund-detail">
      <div className="pd-topbar">
        <div className="pd-topbar-left">
          <a onClick={onBack} style={{ alignItems: "center", color: "var(--purple)", cursor: "pointer", display: "inline-flex", gap: 4 }}><Sym name="group" size={14} /> People</a>
          <span className="text-outline-variant">/</span>
          <b style={{ color: "var(--ink)", fontWeight: 600 }}>{fullName}</b>
          <span className="breadcrumb-code">{recordCode(person.id)}</span>
          <span className="detail-meta-dot" />
          <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="schedule" size={13} /> Added {relativeTime(person.created_at)}</span>
        </div>
        <div className="pd-topbar-right">
          <span className="pd-dossier-chip"><i />{titleCase(stage.replace("_operator", " operator"))} Dossier</span>
          <button type="button" className={`pd-icon-btn ${bookmarked ? "active" : ""}`} title={bookmarked ? "Remove Bookmark" : "Bookmark Record"} aria-pressed={bookmarked} onClick={() => toggleBookmark(person.id)}>
            <Sym name={bookmarked ? "bookmark" : "bookmark_border"} size={17} />
          </button>
          <button type="button" className="pd-icon-btn" title="Share Dossier" onClick={handleCopyLink}>
            <Sym name={linkCopied ? "check" : "share"} size={17} />
          </button>
        </div>
      </div>

      <div className="detail-header">
        <div className="detail-title-row">
          <span className="person-avatar detail-avatar hero-avatar">{initials}</span>
          <div>
            <div className="detail-title-row" style={{ marginBottom: 4 }}>
              <h1>{fullName}</h1>
              <StagePill stage={stage} />
              {sideRoleTypes.map((type) => <span key={type} className="detail-pill">{titleCase(type)}</span>)}
              {person.endurance_backed && <span className="detail-backed-outline"><Sym name="stars" size={13} /> Endurance Backed</span>}
            </div>
            <div className="detail-meta-row">
              {person.email && <a className="linkedin-link" style={{ alignItems: "center", display: "inline-flex", gap: 4 }} href={`mailto:${person.email}`}><Sym name="mail" size={13} />{person.email}</a>}
              {person.linkedin_url && <span className="detail-meta-dot" />}
              {person.linkedin_url && <a className="linkedin-link" style={{ alignItems: "center", display: "inline-flex", gap: 4 }} href={person.linkedin_url} target="_blank" rel="noreferrer"><Sym name="link" size={13} />{person.linkedin_url.replace(/^https?:\/\//, "")}</a>}
              {person.phone && <span className="detail-meta-dot" />}
              {person.phone && <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="call" size={13} />{person.phone}</span>}
              {person.country && <span className="detail-meta-dot" />}
              {person.country && <span style={{ alignItems: "center", display: "inline-flex", gap: 4 }}><Sym name="location_on" size={13} />{person.country}</span>}
            </div>
            <div className="detail-meta-row">
              {!!person.endurance_leads?.length && <span><b>Internal Leads:</b> {person.endurance_leads.join(", ")}</span>}
              {person.last_contact_at && <span><b>Last Contact:</b> {relativeTime(person.last_contact_at)}</span>}
            </div>
          </div>
        </div>
        <div className="detail-actions">
          <button type="button" className="light-action" onClick={() => onRecordLifecycleEvent(person.id)}><Sym name="timeline" size={15} /> Record Lifecycle Event</button>
          <button type="button" className="light-action" onClick={() => setInteractionModal("call")}><Sym name="phone_in_talk" size={15} /> Log Interaction</button>
          <button type="button" className="light-action" onClick={() => setInteractionModal("note")}><Sym name="note_add" size={15} /> Add Note</button>
          <button type="button" className="dark-action" onClick={() => onEdit(person.id)}><Sym name="edit" size={15} /> Edit</button>
          <Dropdown
            label={<Sym name="more_horiz" size={16} />}
            open={moreMenuOpen}
            onToggle={() => setMoreMenuOpen((current) => !current)}
            onDismiss={() => setMoreMenuOpen(false)}
            menuClassName="detail-more-menu"
          >
            <button type="button" onClick={handleCopyLink}>
              <Sym name="link" size={15} /> {linkCopied ? "Copied!" : "Copy Link"}
            </button>
            <button type="button" className="danger-item" onClick={() => { setMoreMenuOpen(false); onDelete(person.id); }}>
              <Sym name="delete" size={15} /> Delete Person
            </button>
          </Dropdown>
        </div>
        <div className="detail-tabs">
          {TABS.map((tab) => {
            const counts: Partial<Record<Tab, number>> = {
              Activity: interactions.length,
              Relationships: person.roles.length,
              Investments: investorRoles.length,
              Notes: notes.length,
            };
            return (
              <button type="button" key={tab} className={activeTab === tab ? "selected" : ""} onClick={() => setActiveTab(tab)}>
                {tab}
                {tab !== "Overview" && <span>{counts[tab] ?? 0}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === "Activity" && (
        <div className="detail-card">
          {interactions.length ? <ul className="activity-stream">{interactions.map((item) => <InteractionRow key={item.id} interaction={item} onEdit={() => setEditingInteraction(item)} onDelete={() => setPendingDeleteInteraction(item)} />)}</ul> : <p className="detail-placeholder">No interactions logged yet.</p>}
        </div>
      )}
      {activeTab === "Notes" && (
        <div className="detail-card">
          {notes.length ? <ul className="activity-stream">{notes.map((item) => <InteractionRow key={item.id} interaction={item} onEdit={() => setEditingInteraction(item)} onDelete={() => setPendingDeleteInteraction(item)} />)}</ul> : <p className="detail-placeholder">No notes logged yet.</p>}
        </div>
      )}
      {activeTab === "Relationships" && (
        <div className="detail-card">
          {person.roles.length ? (
            <ul className="timeline-list">
              {person.roles.map((role) => (
                <li key={`${role.organization_id}-${role.role_type}`} className="timeline-item accent">
                  <div className="timeline-title">{role.organization_name}</div>
                  <div className="timeline-subtitle">{[titleCase(role.role_type), role.title].filter(Boolean).join(" · ")}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="detail-placeholder">No relationships on file yet.</p>
          )}
        </div>
      )}
      {activeTab === "Investments" && <div className="detail-card detail-placeholder">This view isn&rsquo;t built yet — check back once Investments is wired up.</div>}

      {activeTab === "Overview" && (
        <>
          <div className="lifecycle-card">
            <div className="lifecycle-head" style={{ justifyContent: "space-between" }}>
              <div style={{ alignItems: "center", display: "flex", gap: 8 }}><Sym name="route" size={17} className="lifecycle-icon" /><span className="detail-card-label">ETA Lifecycle Journey &amp; Provenance</span></div>
              <div className="lifecycle-legend">
                <span><i className="completed" /> Completed</span>
                <span><i className="active" /> Active</span>
                <span><i className="future" /> Future</span>
              </div>
            </div>
            <div className="lifecycle-stages">
              <div className={`lifecycle-stage ${phaseStatus(0) === "active" ? "current" : ""} ${phaseStatus(0) === "planned" ? "future" : ""}`}>
                {phaseStatus(0) === "active" && <span className="lifecycle-current-flag">Current Stage</span>}
                <div>
                  <div className="lifecycle-stage-label">PHASE 1 · PROSPECT<PhaseBadge status={phaseStatus(0)} /></div>
                  <div className="lifecycle-stage-name">Prospect</div>
                  <div className="lifecycle-stage-sub">{person.lead_source ?? "No lead source on file"}</div>
                </div>
                <div className="lifecycle-footer">
                  <span>Added {formatMonthYear(person.created_at)}</span>
                  <span className="accent">{prospectPeriod?.prospect_score != null ? `Prospect Score: ${prospectPeriod.prospect_score}` : "Not on file"}</span>
                </div>
              </div>
              <div className={`lifecycle-stage ${phaseStatus(1) === "active" ? "current" : ""} ${phaseStatus(1) === "planned" ? "future" : ""}`}>
                {phaseStatus(1) === "active" && <span className="lifecycle-current-flag">Current Stage</span>}
                <div>
                  <div className="lifecycle-stage-label">PHASE 2 · SEARCHER<PhaseBadge status={phaseStatus(1)} /></div>
                  <div className="lifecycle-stage-name">Searcher</div>
                  {searcherPeriod?.organization_name ? <a className="lifecycle-org-link" href="#" style={{ display: "block", marginTop: 4 }}>{searcherPeriod.organization_name}</a> : <div className="lifecycle-stage-sub">Not yet reached</div>}
                </div>
                <div className="lifecycle-footer">
                  <span>{searcherFooter.left}</span>
                  <span className="accent">{searcherFooter.right}</span>
                </div>
              </div>
              <div className={`lifecycle-stage ${phaseStatus(2) === "active" ? "current" : ""} ${phaseStatus(2) === "planned" ? "future" : ""}`}>
                {phaseStatus(2) === "active" && <span className="lifecycle-current-flag">Current Stage</span>}
                <div>
                  <div className="lifecycle-stage-label">PHASE 3 · OPERATOR<PhaseBadge status={phaseStatus(2)} /></div>
                  <div className="lifecycle-stage-name">Operator</div>
                  {operatorPeriod?.organization_name ? <a className="lifecycle-org-link" href="#" style={{ display: "block", marginTop: 4 }}>{operatorPeriod.organization_name}</a> : <div className="lifecycle-stage-sub">Not yet reached</div>}
                </div>
                <div className="lifecycle-footer">
                  <span>{operatorFooter.left}</span>
                  <span className="accent">{operatorFooter.right}</span>
                </div>
              </div>
              <div className={`lifecycle-stage ${phaseStatus(3) === "active" ? "current" : ""} ${phaseStatus(3) === "planned" ? "future" : ""}`}>
                {phaseStatus(3) === "active" && <span className="lifecycle-current-flag">Current Stage</span>}
                <div>
                  <div className="lifecycle-stage-label">PHASE 4 · EXITED OPERATOR<PhaseBadge status={phaseStatus(3)} /></div>
                  <div className="lifecycle-stage-name">Exited Operator</div>
                  {exitedPeriod?.organization_name ? <a className="lifecycle-org-link" href="#" style={{ display: "block", marginTop: 4 }}>{exitedPeriod.organization_name}</a> : <div className="lifecycle-stage-sub">Not yet reached</div>}
                </div>
                <div className="lifecycle-footer">
                  <span>{exitedPeriod?.started_on ? `Exited ${formatMonthYear(exitedPeriod.started_on)}` : exitedPeriod ? "Not on file" : "Not yet reached"}</span>
                  <span className="accent">{exitedPeriod ? "Completed" : "Future"}</span>
                </div>
              </div>
            </div>
          </div>

          <Section title="Person Record Details" icon="badge" tag={<span className="detail-id">V1 CRM Record</span>}>
            <div className="dossier-rows">
              {dossier.map((field) => (
                <div key={field.label} className="dossier-row">
                  <span className="dossier-row-label">{field.label}</span>
                  <span className="dossier-row-value">{field.value}</span>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Linked CRM Records &amp; Relationships" icon="hub" tag={<span className="detail-id">{connectedCount} Connected Records</span>}>
            <div className="dossier-grid">
              {linkedBoxes.map((box) => (
                <div key={box.label} className="nested-box">
                  <span className="linked-box-label">{box.label}</span>
                  <div style={{ alignItems: "center", display: "flex", gap: 8 }}>
                    {box.badge && <span className="linked-icon-badge">{box.badge}</span>}
                    {box.icon && <span className="linked-icon-badge"><Sym name={box.icon} size={14} /></span>}
                    {box.content}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Education &amp; Employment History" icon="school" tag={<span className="detail-id">{educationEntries.length + employmentEntries.length ? "On File" : "No records"}</span>}>
            <div className="detail-columns" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <div className="nested-box">
                <span className="dossier-label" style={{ alignItems: "center", display: "flex", gap: 6 }}><Sym name="menu_book" size={14} /> Education</span>
                <ul className="timeline-list">
                  {educationEntries.length ? educationEntries.map((entry, index) => (
                    <li key={entry.title} className={`timeline-item ${index === 0 ? "accent" : "muted"}`}>
                      <div className="timeline-title">{entry.title}</div>
                      {entry.subtitle && <div className="timeline-subtitle">{entry.subtitle}</div>}
                    </li>
                  )) : <li className="timeline-item"><span className="detail-subtext">Not on file</span></li>}
                </ul>
              </div>
              <div className="nested-box">
                <span className="dossier-label" style={{ alignItems: "center", display: "flex", gap: 6 }}><Sym name="work" size={14} /> Employment History</span>
                <ul className="timeline-list">
                  {employmentEntries.length ? employmentEntries.map((entry, index) => (
                    <li key={`${entry.title}-${entry.subtitle}`} className={`timeline-item ${index === 0 ? "accent" : "muted"}`}>
                      <div className="timeline-title">{entry.title}</div>
                      <div className="timeline-subtitle">{entry.subtitle}</div>
                    </li>
                  )) : <li className="timeline-item"><span className="detail-subtext">Not on file</span></li>}
                </ul>
              </div>
            </div>
          </Section>
        </>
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
        <div className="modal-backdrop" onMouseDown={() => setPendingDeleteInteraction(null)}>
          <section className="stitch-modal confirm-modal" role="alertdialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-title">
              <div><span>CONFIRM DELETE</span><h2>Are you sure?</h2></div>
              <button onClick={() => setPendingDeleteInteraction(null)} aria-label="Close">×</button>
            </div>
            <p>Delete this {pendingDeleteInteraction.interaction_type === "note" ? "note" : "logged interaction"}? This cannot be undone.</p>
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
