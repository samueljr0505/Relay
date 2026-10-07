"use client";

import { FormEvent, useEffect, useState } from "react";

import { updateAcquisitionDate } from "@/features/operating-companies/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { useActingTeamMember } from "@/features/people/view-preferences";

/** Fills in or corrects when the company was acquired. The date carries through to the fund's
 * search end date and to the Searcher → Operator move the acquisition recorded. */
export default function EditAcquisitionDateModal({
  companyId,
  companyName,
  fundName,
  currentDate,
  onClose,
  onSaved,
}: {
  companyId: string;
  companyName: string;
  fundName: string | null;
  currentDate: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [acquiredOn, setAcquiredOn] = useState(currentDate ?? "");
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
    if (!acquiredOn) {
      setError("Enter the date the company was acquired.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await updateAcquisitionDate(companyId, acquiredOn, actingTeamMemberId);
      onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the acquisition date.");
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="edit-acq-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="edit-acq-title">{currentDate ? "Correct Acquisition Date" : "Set Acquisition Date"}</h2><p className="modal-subtitle">{companyName}{fundName ? ` · acquired by ${fundName}` : ""}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-field">
              <label htmlFor="ead-date">Acquired On</label>
              <input id="ead-date" type="date" value={acquiredOn} max={localIsoDate()} onChange={(event) => setAcquiredOn(event.target.value)} />
            </div>
            <p className="field-hint">This also updates the fund&apos;s search end date and the dates on the searchers&apos; move to operator, wherever those were empty or held the old date.</p>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save date"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
