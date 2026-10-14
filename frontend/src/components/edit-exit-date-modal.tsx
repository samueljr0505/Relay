"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { updateExitDate } from "@/features/operating-companies/api";
import { localIsoDate } from "@/features/people/lifecycle";

/** Fills in or corrects when an exited company exited. The date carries through to the operators
 * and board seats that ended with the exit, wherever they held the old date. */
export default function EditExitDateModal({
  companyId,
  companyName,
  currentDate,
  onClose,
  onSaved,
}: {
  companyId: string;
  companyName: string;
  currentDate: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [exitedOn, setExitedOn] = useState(currentDate ?? "");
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
    if (!exitedOn) {
      setError("Enter the date the company exited.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await updateExitDate(companyId, exitedOn);
      onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the exit date.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="edit-exit-title" onClose={onClose}>
      <ModalHeader id="edit-exit-title" title={currentDate ? "Correct Exit Date" : "Set Exit Date"} subtitle={companyName} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="eed-date">Exited On</label>
            <input id="eed-date" type="date" value={exitedOn} max={localIsoDate()} onChange={(event) => setExitedOn(event.target.value)} />
          </div>
          <p className={form.fieldHint}>This also updates the dates operators and board members left, wherever those held the old exit date. Dates that were unknown stay unknown; set them from each person&apos;s record.</p>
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
