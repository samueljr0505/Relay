"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { localIsoDate } from "@/features/people/lifecycle";
import { updateConclusionDate } from "@/features/search-funds/api";

/** Fills in or corrects when a concluded search ended. The date carries through to the searchers
 * the conclusion returned to the prospect pool, wherever they held the old date. */
export default function EditConclusionDateModal({
  fundId,
  fundName,
  currentDate,
  onClose,
  onSaved,
}: {
  fundId: string;
  fundName: string;
  currentDate: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [endedOn, setEndedOn] = useState(currentDate ?? "");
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
    if (!endedOn) {
      setError("Enter the date the search ended.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await updateConclusionDate(fundId, endedOn);
      onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the conclusion date.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="edit-conclusion-title" onClose={onClose}>
      <ModalHeader id="edit-conclusion-title" title={currentDate ? "Correct Search End Date" : "Set Search End Date"} subtitle={fundName} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="ecd-date">Search Ended On</label>
            <input id="ecd-date" type="date" value={endedOn} max={localIsoDate()} onChange={(event) => setEndedOn(event.target.value)} />
          </div>
          <p className={form.fieldHint}>This also updates the dates searchers returned to the prospect pool, wherever those held the old date. Dates that were unknown stay unknown; set them from each person&apos;s record.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save date"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
