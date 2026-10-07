"use client";

import { FormEvent, useEffect, useState } from "react";

import OrgSelect from "@/components/org-select";
import { createOpportunity, updateOpportunity } from "@/features/opportunities/api";
import {
  OPPORTUNITY_SOURCE_LABELS,
  OPPORTUNITY_STAGE_LABELS,
  OpportunityRecord,
  OpportunitySource,
  OpportunityStage,
} from "@/features/opportunities/types";
import { createOrganization, fetchOrganizations, OrganizationRecord } from "@/features/organizations/api";
import { Searcher } from "@/features/search-funds/types";

/** Strips comma thousands-separators before parsing, e.g. "4,500,000" -> 4500000. */
function parseAmount(text: string): number | null {
  const value = Number(text.replace(/,/g, "").trim());
  return text.trim() && Number.isFinite(value) ? value : null;
}

/** Formats digits with thousands commas as the user types, e.g. "4500000" -> "4,500,000". */
function formatWithCommas(text: string): string {
  const clean = text.replace(/[^\d.]/g, "");
  const dot = clean.indexOf(".");
  const wholePart = dot === -1 ? clean : clean.slice(0, dot);
  const decimalPart = dot === -1 ? "" : clean.slice(dot);
  return wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + decimalPart;
}

export default function AddOpportunityModal({
  fundOrganizationId,
  fundName,
  searchers,
  opportunity,
  onClose,
  onSaved,
}: {
  fundOrganizationId: string;
  fundName: string;
  /** Possible deal owners — kept to this fund's own searchers, the people actually working its pipeline. */
  searchers: Searcher[];
  /** Present when editing an existing opportunity; absent when recording a new one. */
  opportunity?: OpportunityRecord;
  onClose: () => void;
  onSaved: (opportunity: OpportunityRecord) => void;
}) {
  const [targets, setTargets] = useState<OrganizationRecord[]>([]);
  const [targetCompanyId, setTargetCompanyId] = useState(opportunity?.target_company_id ?? "");
  const [ownerPersonId, setOwnerPersonId] = useState(opportunity?.owner_person_id ?? "");
  const [stage, setStage] = useState<OpportunityStage>(opportunity?.stage ?? "sourced");
  const [source, setSource] = useState<OpportunitySource>(opportunity?.source ?? "other");
  const [proprietary, setProprietary] = useState(opportunity?.proprietary ?? false);
  const [purchasePrice, setPurchasePrice] = useState(formatWithCommas(opportunity?.purchase_price ?? ""));
  const [ebitda, setEbitda] = useState(formatWithCommas(opportunity?.ebitda ?? ""));
  const [sde, setSde] = useState(formatWithCommas(opportunity?.sde ?? ""));
  const [purchaseMultiple, setPurchaseMultiple] = useState(opportunity?.purchase_multiple ?? "");
  const [targetCloseDate, setTargetCloseDate] = useState(opportunity?.target_close_date ?? "");
  const [notes, setNotes] = useState(opportunity?.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchOrganizations("operating_company").then(setTargets).catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleCreateTarget(name: string) {
    const organization = await createOrganization(name, "operating_company");
    setTargets((current) => [...current, organization]);
    setTargetCompanyId(organization.id);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!targetCompanyId) {
      setError("Select or create the target company.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const values = {
        target_company_id: targetCompanyId,
        owner_person_id: ownerPersonId || null,
        stage,
        source,
        proprietary,
        purchase_price: parseAmount(purchasePrice),
        ebitda: parseAmount(ebitda),
        sde: parseAmount(sde),
        purchase_multiple: purchaseMultiple.toString().trim() && Number.isFinite(Number(purchaseMultiple)) ? Number(purchaseMultiple) : null,
        target_close_date: targetCloseDate || null,
        notes: notes.trim() || null,
      };
      const saved = opportunity
        ? await updateOpportunity(opportunity.id, values)
        : await createOpportunity(fundOrganizationId, values);
      onSaved(saved);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this opportunity.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="add-opportunity-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-opportunity-title">{opportunity ? "Edit Opportunity" : "Add Opportunity"}</h2><p className="modal-subtitle">{opportunity ? `Update this target in ${fundName}'s pipeline` : `Track a company ${fundName} is pursuing`}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field span-2">
                <label htmlFor="ao-target">Target Company<span className="required-mark">*</span></label>
                <OrgSelect
                  id="ao-target"
                  organizations={targets}
                  value={targetCompanyId}
                  onChange={setTargetCompanyId}
                  onCreate={handleCreateTarget}
                  placeholder="Select or search target company…"
                  createLabel="Create Target Company"
                />
              </div>
              <div className="form-field">
                <label htmlFor="ao-stage">Stage</label>
                <select id="ao-stage" value={stage} onChange={(event) => setStage(event.target.value as OpportunityStage)}>
                  {(Object.keys(OPPORTUNITY_STAGE_LABELS) as OpportunityStage[]).map((option) => <option key={option} value={option}>{OPPORTUNITY_STAGE_LABELS[option]}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="ao-source">Source</label>
                <select id="ao-source" value={source} onChange={(event) => setSource(event.target.value as OpportunitySource)}>
                  {(Object.keys(OPPORTUNITY_SOURCE_LABELS) as OpportunitySource[]).map((option) => <option key={option} value={option}>{OPPORTUNITY_SOURCE_LABELS[option]}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="ao-owner">Owner</label>
                <select id="ao-owner" value={ownerPersonId} onChange={(event) => setOwnerPersonId(event.target.value)}>
                  <option value="">Unassigned</option>
                  {searchers.map((searcher) => <option key={searcher.person_id} value={searcher.person_id}>{searcher.name}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="ao-proprietary" style={{ alignItems: "center", display: "flex", flexDirection: "row", gap: 6 }}>
                  <input id="ao-proprietary" type="checkbox" checked={proprietary} onChange={(event) => setProprietary(event.target.checked)} />
                  Proprietary deal
                </label>
              </div>
              <div className="form-field">
                <label htmlFor="ao-price">Purchase Price</label>
                <input id="ao-price" type="text" inputMode="decimal" value={purchasePrice} onChange={(event) => setPurchasePrice(formatWithCommas(event.target.value))} placeholder="$" />
              </div>
              <div className="form-field">
                <label htmlFor="ao-close-date">Target Close Date</label>
                <input id="ao-close-date" type="date" value={targetCloseDate} onChange={(event) => setTargetCloseDate(event.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="ao-ebitda">EBITDA</label>
                <input id="ao-ebitda" type="text" inputMode="decimal" value={ebitda} onChange={(event) => setEbitda(formatWithCommas(event.target.value))} placeholder="$" />
              </div>
              <div className="form-field">
                <label htmlFor="ao-sde">SDE</label>
                <input id="ao-sde" type="text" inputMode="decimal" value={sde} onChange={(event) => setSde(formatWithCommas(event.target.value))} placeholder="$" />
              </div>
              <div className="form-field">
                <label htmlFor="ao-multiple">Purchase Multiple</label>
                <input id="ao-multiple" type="text" inputMode="decimal" value={purchaseMultiple} onChange={(event) => setPurchaseMultiple(event.target.value)} placeholder="e.g. 4.5" />
              </div>
              <div className="form-field span-2">
                <label htmlFor="ao-notes">Notes</label>
                <textarea id="ao-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
              </div>
            </div>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Only the target company is required — record what you know now and fill in the rest later.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : opportunity ? "Save changes" : "Add Opportunity"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
