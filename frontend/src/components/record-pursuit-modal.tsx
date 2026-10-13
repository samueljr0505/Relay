"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { createOpportunity } from "@/features/opportunities/api";
import {
  OPPORTUNITY_SOURCE_LABELS,
  OPPORTUNITY_STAGE_LABELS,
  OpportunitySource,
  OpportunityStage,
} from "@/features/opportunities/types";
import { fetchSearchFunds } from "@/features/search-funds/api";
import { SearchFundRecord } from "@/features/search-funds/types";
import { cx } from "@/lib/cx";

/** Records that a search fund pursued this company, from the company's side: the same pipeline
 * entry the fund's own Pipeline tab creates, for when the pursuit is only known after the fact
 * (an earlier offer, a fund that passed). Price, owner and the rest can be added from the fund. */
export default function RecordPursuitModal({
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
  const [funds, setFunds] = useState<SearchFundRecord[]>([]);
  const [fundId, setFundId] = useState("");
  const [stage, setStage] = useState<OpportunityStage>("passed");
  const [source, setSource] = useState<OpportunitySource>("other");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchSearchFunds().then((items) => setFunds([...items].sort((a, b) => a.name.localeCompare(b.name)))).catch(() => setFunds([]));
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
      setError("Choose the search fund that pursued this company.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await createOpportunity(fundId, {
        target_company_id: companyId,
        owner_person_id: null,
        stage,
        source,
        proprietary: source === "proprietary",
        purchase_price: null,
        ebitda: null,
        sde: null,
        purchase_multiple: null,
        target_close_date: null,
        notes: notes.trim() || null,
      });
      onRecorded();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not record this pursuit.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="wide" labelledBy="record-pursuit-title" onClose={onClose}>
      <ModalHeader id="record-pursuit-title" title="Record Past Pursuit" subtitle={companyName} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={cx(form.grid, form.two)}>
            <div className={cx(form.field, form.span2)}>
              <label htmlFor="rp-fund">Search Fund<span className={form.requiredMark}>*</span></label>
              <select id="rp-fund" value={fundId} onChange={(event) => setFundId(event.target.value)}>
                <option value="">Select a search fund…</option>
                {funds.map((fund) => <option key={fund.organization_id} value={fund.organization_id}>{fund.name}</option>)}
              </select>
            </div>
            <div className={form.field}>
              <label htmlFor="rp-stage">Outcome</label>
              <select id="rp-stage" value={stage} onChange={(event) => setStage(event.target.value as OpportunityStage)}>
                {(Object.keys(OPPORTUNITY_STAGE_LABELS) as OpportunityStage[]).map((option) => <option key={option} value={option}>{OPPORTUNITY_STAGE_LABELS[option]}</option>)}
              </select>
              <span className={form.fieldHint}>The furthest stage the pursuit reached.</span>
            </div>
            <div className={form.field}>
              <label htmlFor="rp-source">Source</label>
              <select id="rp-source" value={source} onChange={(event) => setSource(event.target.value as OpportunitySource)}>
                {(Object.keys(OPPORTUNITY_SOURCE_LABELS) as OpportunitySource[]).map((option) => <option key={option} value={option}>{OPPORTUNITY_SOURCE_LABELS[option]}</option>)}
              </select>
            </div>
            <div className={cx(form.field, form.span2)}>
              <label htmlFor="rp-notes">Notes</label>
              <textarea id="rp-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
            </div>
          </div>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter note="ⓘ Price, owner and other details can be added from the fund's own Pipeline tab.">
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Record Pursuit"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
