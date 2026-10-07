"use client";

import { FormEvent, useEffect, useState } from "react";

import { useActingTeamMember } from "@/features/people/view-preferences";
import { addPortfolioCompany, fetchSearchFunds } from "@/features/search-funds/api";
import { SearchFundRecord } from "@/features/search-funds/types";

/** Records that a search fund acquired an existing company — the same workflow as Add Company's
 * "Acquired by Search Fund" and the Search Fund page's Add Portfolio Company. */
export default function RecordAcquisitionModal({
  companyId,
  companyName,
  onClose,
  onRecorded,
}: {
  companyId: string;
  companyName: string;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [funds, setFunds] = useState<SearchFundRecord[]>([]);
  const [fundId, setFundId] = useState("");
  const [acquiredOn, setAcquiredOn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchSearchFunds().then((items) => setFunds(items.filter((fund) => fund.phase !== "closed").sort((a, b) => a.name.localeCompare(b.name)))).catch(() => setFunds([]));
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!fundId) {
      setError("Choose the search fund that acquired this company.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await addPortfolioCompany(fundId, { operating_company_id: companyId, effective_on: acquiredOn || null, actor_id: actingTeamMemberId });
      onRecorded();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not record this acquisition.");
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="record-acq-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="record-acq-title">Record Acquisition</h2><p className="modal-subtitle">{companyName}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field">
                <label htmlFor="ra-fund">Acquired by Search Fund<span className="required-mark">*</span></label>
                <select id="ra-fund" value={fundId} onChange={(event) => setFundId(event.target.value)}>
                  <option value="">Select a search fund…</option>
                  {funds.map((fund) => <option key={fund.organization_id} value={fund.organization_id}>{fund.name}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="ra-date">Acquired On</label>
                <input id="ra-date" type="date" value={acquiredOn} onChange={(event) => setAcquiredOn(event.target.value)} />
                <span className="field-hint">Leave blank if the close date isn&apos;t known.</span>
              </div>
            </div>
            <p className="field-hint">The fund becomes Acquired, and any of its searchers still searching become operators of this company.</p>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Record Acquisition"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
