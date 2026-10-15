"use client";

import { FormEvent, useEffect, useState } from "react";

import { Field, LEAD_SOURCES } from "@/components/person-form-shared";
import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { bulkSetPeopleLeadSource } from "@/features/people/api";

/** Sets the same lead source on every selected person, or clears it when left blank. All of them change or none do. */
export default function SetLeadSourceModal({
  personIds,
  onClose,
  onSaved,
}: {
  personIds: string[];
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const [leadSource, setLeadSource] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      onSaved(await bulkSetPeopleLeadSource(personIds, leadSource.trim() || null));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not set the lead source.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="set-lead-source-title" onClose={onClose}>
      <ModalHeader id="set-lead-source-title" title="Set Lead Source" subtitle={`${personIds.length} selected ${personIds.length === 1 ? "person" : "people"}`} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <Field label="Lead Source" htmlFor="sls-lead-source">
            <input id="sls-lead-source" type="text" list="sls-lead-sources" value={leadSource} onChange={(event) => setLeadSource(event.target.value)} placeholder="e.g. Stanford GSB Referral" />
            <datalist id="sls-lead-sources">{LEAD_SOURCES.map((option) => <option key={option} value={option} />)}</datalist>
          </Field>
          <p className={form.fieldHint}>Replaces their current lead source. Leave it blank to clear it.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Apply"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
