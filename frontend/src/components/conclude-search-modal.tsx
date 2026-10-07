"use client";

import { FormEvent, useEffect, useState } from "react";

import { concludeSearch } from "@/features/search-funds/api";
import { SearchFundRecord } from "@/features/search-funds/types";
import { useActingTeamMember } from "@/features/people/view-preferences";

function localIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Concludes a search that's ending without an acquisition — the counterpart to Record
 * Acquisition. A dedicated action rather than a status edit: it also returns any current
 * searchers at this fund to the prospect pool (see the backend guard on generic PATCH). */
export default function ConcludeSearchModal({
  fund,
  onClose,
  onConcluded,
}: {
  fund: SearchFundRecord;
  onClose: () => void;
  onConcluded: (updated: SearchFundRecord) => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [effectiveOn, setEffectiveOn] = useState(localIsoDate());
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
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
      const updated = await concludeSearch(fund.organization_id, {
        effective_on: effectiveOn || null,
        reason: reason.trim() || null,
        notes: notes.trim() || null,
        actor_id: actingTeamMemberId,
      });
      onConcluded(updated);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not conclude the search.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide compact confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="conclude-search-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><span>CONCLUDE SEARCH</span><h2 id="conclude-search-title">Conclude {fund.name}?</h2></div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={submitting}>×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <p>This records that {fund.name}&apos;s search ended without an acquisition. Its status becomes Concluded, and any current searchers there return to the prospect pool.</p>
            <div className="form-grid two">
              <div className="form-field">
                <label htmlFor="cs-date">Conclusion Date</label>
                <input id="cs-date" type="date" value={effectiveOn} onChange={(event) => setEffectiveOn(event.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="cs-reason">Reason</label>
                <input id="cs-reason" type="text" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. No suitable deal found" />
              </div>
              <div className="form-field span-2">
                <label htmlFor="cs-notes">Notes</label>
                <textarea id="cs-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
              </div>
            </div>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose} disabled={submitting}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Concluding…" : "Conclude Search"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
