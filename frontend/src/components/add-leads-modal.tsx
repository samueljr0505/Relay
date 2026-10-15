"use client";

import { FormEvent, useEffect, useState } from "react";

import { Field, LeadsPicker } from "@/components/person-form-shared";
import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { bulkAddPeopleLeads } from "@/features/people/api";
import { useTeamMembers } from "@/features/people/use-team-members";

/** Adds the chosen team members as leads on every selected person. Existing leads stay; all of them change or none do. */
export default function AddLeadsModal({
  personIds,
  onClose,
  onSaved,
}: {
  personIds: string[];
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const { teamMembers, loaded } = useTeamMembers();
  const [leads, setLeads] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function toggleLead(name: string) {
    setLeads((current) => (current.includes(name) ? current.filter((lead) => lead !== name) : [...current, name]));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (leads.length === 0) {
      setError("Choose at least one lead to add.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      onSaved(await bulkAddPeopleLeads(personIds, leads));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add the leads.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="add-leads-title" onClose={onClose}>
      <ModalHeader id="add-leads-title" title="Add Lead(s)" subtitle={`${personIds.length} selected ${personIds.length === 1 ? "person" : "people"}`} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <Field label="Lead(s)" htmlFor="al-leads">
            <LeadsPicker id="al-leads" teamMembers={teamMembers} loaded={loaded} selected={leads} onToggle={toggleLead} />
          </Field>
          <p className={form.fieldHint}>Added to any leads they already have. Nobody is removed.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Add"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
