"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { cx } from "@/lib/cx";
import { updateLifecyclePeriodDates } from "@/features/people/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { LifecyclePeriod, PersonRecord } from "@/features/people/types";

/** Fills in or corrects when one stage of a person's history began and ended. A blank date means
 * unknown. The neighbouring stage's shared date moves with it, so the history stays continuous. */
export default function EditStageDatesModal({
  personId,
  stageLabel,
  period,
  onClose,
  onSaved,
}: {
  personId: string;
  stageLabel: string;
  period: LifecyclePeriod;
  onClose: () => void;
  onSaved: (person: PersonRecord) => void;
}) {
  const [startedOn, setStartedOn] = useState(period.started_on ?? "");
  const [endedOn, setEndedOn] = useState(period.ended_on ?? "");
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
    // Send only what changed, so an untouched date is never rewritten.
    const changes: { started_on?: string | null; ended_on?: string | null } = {};
    if ((startedOn || null) !== period.started_on) changes.started_on = startedOn || null;
    if (!period.is_current && (endedOn || null) !== period.ended_on) changes.ended_on = endedOn || null;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      onSaved(await updateLifecyclePeriodDates(personId, period.id, changes));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save these dates.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="edit-stage-dates-title" onClose={onClose}>
      <ModalHeader id="edit-stage-dates-title" title="Edit Stage Dates" subtitle={[stageLabel, period.organization_name].filter(Boolean).join(" · ")} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={cx(form.grid, form.two)}>
            <div className={form.field}>
              <label htmlFor="esd-start">Started</label>
              <input id="esd-start" type="date" value={startedOn} max={localIsoDate()} onChange={(event) => setStartedOn(event.target.value)} />
            </div>
            <div className={form.field}>
              <label htmlFor="esd-end">Ended</label>
              <input id="esd-end" type="date" value={period.is_current ? "" : endedOn} max={localIsoDate()} disabled={period.is_current} onChange={(event) => setEndedOn(event.target.value)} />
              {period.is_current && <span className={form.fieldHint}>Current stage. Update the stage to end it.</span>}
            </div>
          </div>
          <p className={form.fieldHint}>Clear a date to mark it unknown.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save dates"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
