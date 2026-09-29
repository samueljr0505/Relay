"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { Field, Section } from "@/components/person-form-shared";
import { createInteraction, updateInteraction } from "@/features/people/api";
import { Interaction, InteractionType, TeamMember } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";

const TYPE_LABELS: Record<InteractionType, string> = {
  email: "Email",
  call: "Call",
  meeting: "Meeting",
  note: "Note",
  other: "Other",
};

/** Local "YYYY-MM-DDTHH:mm" for a datetime-local input, defaulting to right now. */
function nowForInput(): string {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

/** Same local "YYYY-MM-DDTHH:mm" format, from an existing interaction's ISO timestamp. */
function toLocalInput(iso: string): string {
  const date = new Date(iso);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

type LogInteractionModalProps = {
  personId: string;
  /** Present when editing an existing interaction instead of logging a new one. */
  interaction?: Interaction;
  /** "note" when opened from Add Note; ignored once `interaction` is set. */
  initialType?: InteractionType;
  /** Organizations already linked to this person (search fund, operating company, board, investor), for a quick pick. */
  relatedOrganizations: { id: string; name: string }[];
  teamMembers: TeamMember[];
  onClose: () => void;
  onLogged: (interaction: Interaction) => void;
};

export default function LogInteractionModal({ personId, interaction, initialType, relatedOrganizations, teamMembers, onClose, onLogged }: LogInteractionModalProps) {
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const [interactionType, setInteractionType] = useState<InteractionType>(interaction?.interaction_type ?? initialType ?? "call");
  const [occurredAt, setOccurredAt] = useState(interaction ? toLocalInput(interaction.occurred_at) : nowForInput());
  const [summary, setSummary] = useState(interaction?.summary ?? "");
  const [organizationId, setOrganizationId] = useState(interaction?.organization_id ?? "");
  const [actingTeamMemberId] = useActingTeamMember();
  // Editing keeps the original creator; a brand-new interaction defaults to whoever this browser
  // is "acting as" (there's no real login to pull from) instead of an empty, misleading "Not set".
  const [loggedById, setLoggedById] = useState(interaction?.logged_by_id ?? actingTeamMemberId ?? "");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isEditing = Boolean(interaction);
  const openedAsNote = (interaction?.interaction_type ?? initialType) === "note";
  const title = isEditing ? (openedAsNote ? "Edit Note" : "Edit Interaction") : (openedAsNote ? "Add Note" : "Log Interaction");
  const submitLabel = isEditing ? "Save Changes" : title;

  useEffect(() => {
    summaryRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setSubmitting(true);
    try {
      const payload = {
        interaction_type: interactionType,
        summary: summary.trim() || null,
        occurred_at: occurredAt ? new Date(occurredAt).toISOString() : null,
        organization_id: organizationId || null,
        logged_by_id: loggedById || null,
      };
      const saved = interaction ? await updateInteraction(interaction.id, payload) : await createInteraction(personId, payload);
      onLogged(saved);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save the interaction.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="log-interaction-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="log-interaction-title">{title}</h2><p className="modal-subtitle">Recorded against this person&rsquo;s activity</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Details">
              <div className="form-grid two">
                <Field label="Type" htmlFor="li-type" required>
                  <select id="li-type" value={interactionType} onChange={(event) => setInteractionType(event.target.value as InteractionType)} required>
                    {(Object.keys(TYPE_LABELS) as InteractionType[]).map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
                  </select>
                </Field>
                <Field label="When" htmlFor="li-when">
                  <input id="li-when" type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} />
                </Field>
              </div>
              <div className="form-field">
                <label htmlFor="li-summary">{interactionType === "note" ? "Note" : "Summary"}</label>
                <textarea id="li-summary" ref={summaryRef} className="activity-note" rows={4} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder={interactionType === "note" ? "What do you want to remember about this person?" : "What happened?"} />
              </div>
              <div className="form-grid two">
                <Field label="About" htmlFor="li-org">
                  <select id="li-org" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)}>
                    <option value="">Not organization-specific</option>
                    {relatedOrganizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
                  </select>
                </Field>
                <Field label="Logged By" htmlFor="li-logged-by">
                  <select id="li-logged-by" value={loggedById} onChange={(event) => setLoggedById(event.target.value)}>
                    <option value="">Not set</option>
                    {teamMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                  </select>
                </Field>
              </div>
            </Section>
            {submitError && <p className="form-error">{submitError}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Shows up on the Activity{interactionType === "note" ? " and Notes" : ""} tab right away.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : submitLabel}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
