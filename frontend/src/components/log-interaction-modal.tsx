"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { Field, Section } from "@/components/person-form-shared";
import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { createInteraction, createOrganizationInteraction, updateInteraction } from "@/features/people/api";
import { Interaction, InteractionType, TeamMember } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { cx } from "@/lib/cx";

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
  /** Opened from an organization's page where the activity is always about that organization
   * (`defaultOrganizationId`): it stays linked and cannot be unticked, and choosing a person is
   * optional. The same single record is added to the person's activity when one is chosen. */
  organizationScoped?: boolean;
  teamMembers: TeamMember[];
  onClose: () => void;
  onLogged: (interaction: Interaction) => void;
};

export default function LogInteractionModal({ personId, people, interaction, initialType, relatedOrganizations, defaultOrganizationId, organizationScoped = false, teamMembers, onClose, onLogged }: LogInteractionModalProps) {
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
  const [selectedPersonId, setSelectedPersonId] = useState(interaction?.person_id ?? personId ?? (organizationScoped ? "" : people?.[0]?.id) ?? "");
  const [actingTeamMemberId] = useActingTeamMember();
  // Who logs a new activity is whoever this browser is acting as, not a choice on the form; editing
  // keeps the original logger.
  const loggedByName = interaction ? interaction.logged_by_name : teamMembers.find((member) => member.id === actingTeamMemberId)?.name ?? null;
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
    if (!interaction && !organizationScoped && !selectedPersonId) {
      setSubmitError("Select who this is about.");
      return;
    }
    if (!interaction && !actingTeamMemberId) {
      setSubmitError("Choose who you are acting as before logging an activity.");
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
      };
      let saved: Interaction;
      if (interaction) saved = await updateInteraction(interaction.id, payload);
      else if (organizationScoped && defaultOrganizationId) saved = await createOrganizationInteraction(defaultOrganizationId, { ...payload, person_id: selectedPersonId || null }, actingTeamMemberId!);
      else saved = await createInteraction(selectedPersonId, payload, actingTeamMemberId!);
      onLogged(saved);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save the interaction.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal size="wide" labelledBy="log-interaction-title" onClose={onClose}>
      <ModalHeader id="log-interaction-title" title={title} subtitle={organizationScoped && !interaction ? "Recorded against this company, and a person if you choose one" : people && !interaction ? "Recorded against a person's activity, shown here too" : interaction && !interaction.person_id ? "Recorded against this company’s activity" : "Recorded against this person’s activity"} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <Section title="Details">
            {people && !interaction && (
              <Field label="Person" htmlFor="li-person" required={!organizationScoped}>
                <select id="li-person" value={selectedPersonId} onChange={(event) => setSelectedPersonId(event.target.value)} required={!organizationScoped}>
                  <option value="">{organizationScoped ? "No specific person" : "Select a person…"}</option>
                  {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </Field>
            )}
            {people && !interaction && !organizationScoped && people.length === 0 && (
              <p className={form.fieldHint}>No one is linked here yet, and every interaction is recorded against a person. Link someone first, then log it.</p>
            )}
            <div className={cx(form.grid, form.two)}>
              <Field label="Type" htmlFor="li-type" required>
                <select id="li-type" value={interactionType} onChange={(event) => setInteractionType(event.target.value as InteractionType)} required>
                  {(Object.keys(TYPE_LABELS) as InteractionType[]).map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
                </select>
              </Field>
              <Field label="When" htmlFor="li-when">
                <input id="li-when" type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} />
              </Field>
            </div>
            <div className={form.field}>
              <label htmlFor="li-summary">{interactionType === "note" ? "Note" : "Summary"}</label>
              <textarea id="li-summary" ref={summaryRef} rows={4} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder={interactionType === "note" ? "What do you want to remember about this person?" : "What happened?"} />
            </div>
            <div className={cx(form.grid, form.two)}>
              <div className={form.field}>
                <label id="li-org-label">About</label>
                {organizationOptions.length === 0 ? (
                  <p className={form.fieldHint}>Not organization-specific.</p>
                ) : (
                  <div role="group" aria-labelledby="li-org-label" className={form.checkboxGroup}>
                    {organizationOptions.map((org) => (
                      <label key={org.id} className={form.checkboxOption}>
                        <input
                          type="checkbox"
                          checked={organizationIds.includes(org.id)}
                          disabled={organizationScoped && org.id === defaultOrganizationId}
                          onChange={(event) => setOrganizationIds((current) => (event.target.checked ? [...current, org.id] : current.filter((id) => id !== org.id)))}
                        />
                        {org.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div className={form.field}>
                <span className={form.staticLabel}>Logged By</span>
                <p className={form.staticValue}>{loggedByName ?? "Not set"}</p>
                {!interaction && !actingTeamMemberId && <span className={form.fieldHint}>Choose who you are acting as first.</span>}
              </div>
            </div>
          </Section>
          {submitError && <p className={form.formError}>{submitError}</p>}
        </ModalBody>
        <ModalFooter note={<>ⓘ Shows up on the Activity{interactionType === "note" ? " and Notes" : ""} tab right away.</>}>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : submitLabel}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
