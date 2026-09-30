"use client";

import { FormEvent, useEffect, useState } from "react";

import OrgSelect from "@/components/org-select";
import { createInvestment, updateInvestment } from "@/features/investments/api";
import { InvestmentRecord } from "@/features/investments/types";
import { createOrganization, fetchOrganizations, OrganizationRecord } from "@/features/organizations/api";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { COMMITMENT_STATUS_LABELS, CommitmentStatus } from "@/features/search-funds/types";

/** Strips comma thousands-separators before parsing, e.g. "10,000,000" -> 10000000. */
function parseAmount(text: string): number | null {
  const value = Number(text.replace(/,/g, "").trim());
  return text.trim() && Number.isFinite(value) ? value : null;
}

/** Formats digits with thousands commas as the user types, e.g. "10000000" -> "10,000,000". */
function formatWithCommas(text: string): string {
  const clean = text.replace(/[^\d.]/g, "");
  const dot = clean.indexOf(".");
  const wholePart = dot === -1 ? clean : clean.slice(0, dot);
  const decimalPart = dot === -1 ? "" : clean.slice(dot);
  return wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + decimalPart;
}

export default function AddInvestorModal({
  recipientOrganizationId,
  fundName,
  investment,
  onClose,
  onSaved,
}: {
  recipientOrganizationId: string;
  fundName: string;
  /** Present when editing an existing investment; absent when recording a new one. */
  investment?: InvestmentRecord;
  onClose: () => void;
  onSaved: (investment: InvestmentRecord) => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [investors, setInvestors] = useState<OrganizationRecord[]>([]);
  const [investorId, setInvestorId] = useState(investment?.investor_organization_id ?? "");
  const [amount, setAmount] = useState(formatWithCommas(investment?.amount ?? ""));
  const [ownershipPercentage, setOwnershipPercentage] = useState(investment?.ownership_percentage ?? "");
  const [investedAt, setInvestedAt] = useState(investment?.invested_at ?? "");
  const [investmentType, setInvestmentType] = useState(investment?.investment_type ?? "");
  const [status, setStatus] = useState<CommitmentStatus | "">(investment?.status ?? "");
  const [notes, setNotes] = useState(investment?.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchOrganizations("investor").then(setInvestors).catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleCreateInvestor(name: string) {
    const organization = await createOrganization(name, "investor");
    setInvestors((current) => [...current, organization]);
    setInvestorId(organization.id);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!investorId) {
      setError("Select or create an investor.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const values = {
        investor_organization_id: investorId,
        investment_type: investmentType.trim() || null,
        amount: parseAmount(amount),
        ownership_percentage: ownershipPercentage.trim() && Number.isFinite(Number(ownershipPercentage)) ? Number(ownershipPercentage) : null,
        invested_at: investedAt || null,
        status: status || null,
        notes: notes.trim() || null,
      };
      const saved = investment
        ? await updateInvestment(investment.id, values)
        : await createInvestment(recipientOrganizationId, { ...values, created_by_id: actingTeamMemberId });
      onSaved(saved);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this investment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="add-investor-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-investor-title">{investment ? "Edit Investment" : "Add Investor"}</h2><p className="modal-subtitle">{investment ? `Update this backing relationship with ${fundName}` : `Record an investor backing ${fundName}`}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field span-2">
                <label htmlFor="ai-investor">Investor<span className="required-mark">*</span></label>
                <OrgSelect
                  id="ai-investor"
                  organizations={investors}
                  value={investorId}
                  onChange={setInvestorId}
                  onCreate={handleCreateInvestor}
                  placeholder="Select or search investor…"
                  createLabel="Create Investor"
                />
              </div>
              <div className="form-field">
                <label htmlFor="ai-amount">Amount</label>
                <input id="ai-amount" type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(formatWithCommas(event.target.value))} placeholder="$" />
              </div>
              <div className="form-field">
                <label htmlFor="ai-ownership">Ownership %</label>
                <input id="ai-ownership" type="text" inputMode="decimal" value={ownershipPercentage} onChange={(event) => setOwnershipPercentage(event.target.value)} placeholder="e.g. 12.5" />
              </div>
              <div className="form-field">
                <label htmlFor="ai-date">Date Invested</label>
                <input id="ai-date" type="date" value={investedAt} onChange={(event) => setInvestedAt(event.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="ai-type">Investment Type</label>
                <input id="ai-type" type="text" value={investmentType} onChange={(event) => setInvestmentType(event.target.value)} placeholder="e.g. Search Capital" />
              </div>
              <div className="form-field">
                <label htmlFor="ai-status">Status</label>
                <select id="ai-status" value={status} onChange={(event) => setStatus(event.target.value as CommitmentStatus | "")}>
                  <option value="">Not set</option>
                  {(Object.keys(COMMITMENT_STATUS_LABELS) as CommitmentStatus[]).map((option) => <option key={option} value={option}>{COMMITMENT_STATUS_LABELS[option]}</option>)}
                </select>
              </div>
              <div className="form-field span-2">
                <label htmlFor="ai-notes">Notes</label>
                <textarea id="ai-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} />
              </div>
            </div>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Only the investor is required — record what you know now and fill in the rest later.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : investment ? "Save changes" : "Add Investor"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
