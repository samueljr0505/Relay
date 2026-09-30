"use client";

import { FormEvent, useEffect, useState } from "react";

import { createOwnership, updateOwnership } from "@/features/ownership/api";
import { OwnershipRecord } from "@/features/ownership/types";

export default function OwnershipModal({
  fundOrganizationId,
  fundName,
  companyName,
  companyOrganizationId,
  ownership,
  onClose,
  onSaved,
}: {
  fundOrganizationId: string;
  fundName: string;
  companyName: string;
  companyOrganizationId: string;
  /** The company's current stake, if one's already on file; absent to record a new one. */
  ownership?: OwnershipRecord;
  onClose: () => void;
  onSaved: (record: OwnershipRecord) => void;
}) {
  const [ownershipType, setOwnershipType] = useState(ownership?.ownership_type ?? "Equity");
  const [percentage, setPercentage] = useState(ownership?.ownership_percentage ?? "");
  const [effectiveFrom, setEffectiveFrom] = useState(ownership?.effective_from ?? "");
  const [effectiveTo, setEffectiveTo] = useState(ownership?.effective_to ?? "");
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
      const values = {
        ownership_type: ownershipType.trim() || "Equity",
        ownership_percentage: percentage.trim() && Number.isFinite(Number(percentage)) ? Number(percentage) : null,
        effective_from: effectiveFrom || null,
        effective_to: effectiveTo || null,
      };
      const saved = ownership
        ? await updateOwnership(ownership.id, values)
        : await createOwnership(fundOrganizationId, { owned_organization_id: companyOrganizationId, ...values });
      onSaved(saved);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this ownership stake.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="ownership-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="ownership-title">{ownership ? "Edit Ownership" : "Record Ownership"}</h2><p className="modal-subtitle">{fundName}&apos;s stake in {companyName}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field">
                <label htmlFor="ow-percentage">Ownership %</label>
                <input id="ow-percentage" type="text" inputMode="decimal" value={percentage} onChange={(event) => setPercentage(event.target.value)} placeholder="e.g. 82.5" />
              </div>
              <div className="form-field">
                <label htmlFor="ow-type">Ownership Type</label>
                <input id="ow-type" type="text" value={ownershipType} onChange={(event) => setOwnershipType(event.target.value)} placeholder="e.g. Equity" />
              </div>
              <div className="form-field">
                <label htmlFor="ow-from">Effective From</label>
                <input id="ow-from" type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="ow-to">Effective To</label>
                <input id="ow-to" type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} />
              </div>
            </div>
            <p className="field-hint">Leave Effective To blank for the current, ongoing stake. Setting it closes this stake out as history — record a new one to replace it.</p>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
