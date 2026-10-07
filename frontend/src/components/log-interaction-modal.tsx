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
  /** Fixed when opened from a Person's own page. Omit and pass `people` instead when opened from
   * an organization's page (e.g. a Search Fund), where who it's about isn't decided yet. */
  personId?: string;
  /** Who to choose from when `personId` isn't fixed — e.g. a fund's searchers. */
  people?: { id: string; name: string }[];
  /** Present when editing an existing interaction instead of logging a new one. */
  interaction?: Interaction;
  /** "note" when opened from Add Note; ignored once `interaction` is set. */
  initialType?: InteractionType;
  /** Organizations already linked to this person (search fund, operating company, board, investor), for a quick pick. */
  relatedOrganizations: { id: string; name: string }[];
  /** Pre-selects "About" — e.g. the fund itself, when opened from a Search Fund's page. */
  defaultOrganizationId?: string;
  teamMembers: TeamMember[];
  onClose: () => void;
  onLogged: (interaction: Interaction) => void;
};

export default function LogInteractionModal({ personId, people, interaction, initialType, relatedOrganizations, defaultOrganizationId, teamMembers, onClose, onLogged }: LogInteractionModalProps) {
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const [interactionType, setInteractionType] = useState<InteractionType>(interaction?.interaction_type ?? initialType ?? "call");
  const [occurredAt, setOccurredAt] = useState(interaction ? toLocalInput(interaction.occurred_at) : nowForInput());
  const [summary, setSummary] = useState(interaction?.summary ?? "");
  // One activity can concern several organizations (a fund and its company); it stays a single record.
  const [organizationIds, setOrganizationIds] = useState<string[]>(
    interaction ? interaction.organizations.map((org) => org.id) : defaultOrganizationId ? [defaultOrganizationId] : [],
  );
  const organizationOptions = [
    ...relatedOrganizations,
    ...(interaction?.organizations ?? []).filter((org) => !relatedOrganizations.some((related) => related.id === org.id)),
  ];
  const [selectedPersonId, setSelectedPersonId] = useState(interaction?.person_id ?? personId ?? people?.[0]?.id ?? "");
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
    if (!interaction && !selectedPersonId) {
      setSubmitError("Select who this is about.");
      return;
    }
    if (!loggedById) {
      setSubmitError("Select who is logging this.");
      return;
    }
    setSubmitError("");
    setSubmitting(true);
    try {
      const payload = {
        interaction_type: interactionType,
        summary: summary.trim() || null,
        occurred_at: occurredAt ? new Date(occurredAt).toISOString() : null,
        organization_ids: organizationIds,
        logged_by_id: loggedById,
      };
      const saved = interaction ? await updateInteraction(interaction.id, payload) : await createInteraction(selectedPersonId, payload);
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
          <div><h2 id="log-interaction-title">{title}</h2><p className="modal-subtitle">{people && !interaction ? "Recorded against a person's activity, shown here too" : "Recorded against this person’s activity"}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Details">
              {people && !interaction && (
                <Field label="Person" htmlFor="li-person" required>
                  <select id="li-person" value={selectedPersonId} onChange={(event) => setSelectedPersonId(event.target.value)} required>
                    <option value="">Select a person…</option>
                    {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                  </select>
                </Field>
              )}
              {people && !interaction && people.length === 0 && (
                <p className="field-hint">No one is linked here yet, and every interaction is recorded against a person. Link someone first, then log it.</p>
              )}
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
                <div className="form-field">
                  <label id="li-org-label">About</label>
                  {organizationOptions.length === 0 ? (
                    <p className="field-hint">Not organization-specific.</p>
                  ) : (
                    <div role="group" aria-labelledby="li-org-label" style={{ display: "grid", gap: 6 }}>
                      {organizationOptions.map((org) => (
                        <label key={org.id} style={{ alignItems: "center", display: "flex", gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={organizationIds.includes(org.id)}
                            onChange={(event) => setOrganizationIds((current) => (event.target.checked ? [...current, org.id] : current.filter((id) => id !== org.id)))}
                          />
                          {org.name}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                <Field label="Logged By" htmlFor="li-logged-by" required>
                  <select id="li-logged-by" value={loggedById} onChange={(event) => setLoggedById(event.target.value)} required>
                    <option value="">Select who is logging this…</option>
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
