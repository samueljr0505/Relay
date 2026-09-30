"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";

import {
  COMMITMENT_STATUS_LABELS,
  CommitmentStatus,
  FUND_STATUS_TONE,
  fundStatus,
  SEARCH_TYPE_LABELS,
  SearchFundFormValues,
  SearchFundRecord,
  SearchType,
} from "@/features/search-funds/types";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="form-section">
      <div className="form-section-head"><span>{title}</span><i /></div>
      {children}
    </div>
  );
}

function Field({ label, htmlFor, required, children }: { label: string; htmlFor: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="form-field">
      <label htmlFor={htmlFor}>{label}{required && <span className="required-mark">*</span>}</label>
      {children}
    </div>
  );
}

/** Comma-separated free text, e.g. "Healthcare, Manufacturing" -> ["Healthcare", "Manufacturing"]. */
function splitList(text: string): string[] {
  return text.split(",").map((item) => item.trim()).filter(Boolean);
}

/** "AUSTIN, TX" / "austin, tx" -> "Austin, TX", regardless of how it was typed. Short (<=2 letter)
 * words are treated as state/country abbreviations and kept uppercase rather than title-cased. */
function titleCaseLocation(value: string): string {
  return value.replace(/[A-Za-z]+/g, (word) => (word.length <= 2 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()));
}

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

type SearchFundModalProps = {
  /** Present when editing; absent when creating. */
  fund?: SearchFundRecord;
  /** All existing funds, for a same-name duplicate warning while creating. */
  existingFunds?: SearchFundRecord[];
  onClose: () => void;
  onSave: (values: SearchFundFormValues, organizationId?: string) => Promise<unknown>;
  /** Opens an existing fund's own detail page instead of creating a new one. */
  onViewExisting?: (organizationId: string) => void;
};

export default function SearchFundModal({ fund, existingFunds, onClose, onSave, onViewExisting }: SearchFundModalProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(fund?.name ?? "");
  const [website, setWebsite] = useState(fund?.website ?? "");
  const [headquarters, setHeadquarters] = useState(fund?.headquarters ?? "");
  const [searchType, setSearchType] = useState<SearchType | "">(fund?.search_type ?? "");
  const [startDate, setStartDate] = useState(fund?.search_start_date ?? "");
  const [targetIndustriesText, setTargetIndustriesText] = useState((fund?.target_industries ?? []).join(", "));
  const [targetGeographiesText, setTargetGeographiesText] = useState((fund?.target_geographies ?? []).join(", "));
  const [targetRevenueMin, setTargetRevenueMin] = useState(formatWithCommas(fund?.target_revenue_min ?? ""));
  const [targetRevenueMax, setTargetRevenueMax] = useState(formatWithCommas(fund?.target_revenue_max ?? ""));
  const [targetEbitdaMin, setTargetEbitdaMin] = useState(formatWithCommas(fund?.target_ebitda_min ?? ""));
  const [targetEbitdaMax, setTargetEbitdaMax] = useState(formatWithCommas(fund?.target_ebitda_max ?? ""));
  const [gapSearchFund, setGapSearchFund] = useState(fund?.gap_search_fund ?? false);
  const [commitmentStatus, setCommitmentStatus] = useState<CommitmentStatus | "">(fund?.commitment_status ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);

  // Only while creating: warn on an exact (case-insensitive) name match instead of silently
  // allowing a second "Meridian Search Partners" or silently blocking a legitimate re-use.
  const possibleDuplicate = !fund
    ? existingFunds?.find((other) => other.name.trim().toLowerCase() === name.trim().toLowerCase())
    : undefined;

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function saveFund() {
    setSubmitting(true);
    setError("");
    try {
      await onSave(
        {
          name,
          website: website.trim() || null,
          headquarters: headquarters.trim() ? titleCaseLocation(headquarters.trim()) : null,
          search_type: searchType || null,
          search_start_date: startDate || null,
          target_industries: splitList(targetIndustriesText),
          target_geographies: splitList(targetGeographiesText),
          target_revenue_min: parseAmount(targetRevenueMin),
          target_revenue_max: parseAmount(targetRevenueMax),
          target_ebitda_min: parseAmount(targetEbitdaMin),
          target_ebitda_max: parseAmount(targetEbitdaMax),
          gap_search_fund: gapSearchFund,
          commitment_status: commitmentStatus || null,
        },
        fund?.organization_id,
      );
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the search fund.");
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Search fund name is required.");
      return;
    }
    if (possibleDuplicate && !duplicateAcknowledged) return;
    await saveFund();
  }

  const title = fund ? "Edit Search Fund" : "Add Search Fund";

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="sf-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div>
            <h2 id="sf-title">{title}</h2>
            <p className="modal-subtitle">
              {fund ? "Update this search fund in the ETA CRM" : "Create a new search fund in the ETA CRM"}
              {fund && <> · <span className={`stage-pill ${FUND_STATUS_TONE[fundStatus(fund.phase)]}`}><i />{fundStatus(fund.phase)}</span></>}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Search Fund">
              <div className="form-grid two">
                <div className="form-field span-2">
                  <label htmlFor="sf-name">Search Fund Name<span className="required-mark">*</span></label>
                  <input id="sf-name" ref={nameRef} type="text" value={name} onChange={(event) => { setName(event.target.value); setDuplicateAcknowledged(false); }} placeholder="e.g. Summit Search Partners" required />
                  {possibleDuplicate && !duplicateAcknowledged && (
                    <p className="form-warning">
                      &ldquo;{possibleDuplicate.name}&rdquo; may already exist.
                      <span className="form-warning-actions">
                        <button type="button" onClick={() => onViewExisting?.(possibleDuplicate.organization_id)}>View existing</button>
                        <button type="button" onClick={() => { setDuplicateAcknowledged(true); saveFund(); }} disabled={submitting}>Create anyway</button>
                      </span>
                    </p>
                  )}
                </div>
                <Field label="Search Fund Type" htmlFor="sf-type">
                  <select id="sf-type" value={searchType} onChange={(event) => setSearchType(event.target.value as SearchType | "")}>
                    <option value="">Not set</option>
                    {(Object.keys(SEARCH_TYPE_LABELS) as SearchType[]).map((type) => <option key={type} value={type}>{SEARCH_TYPE_LABELS[type]}</option>)}
                  </select>
                </Field>
                <Field label="Launch Date" htmlFor="sf-start">
                  <input id="sf-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
                </Field>
                <Field label="Website" htmlFor="sf-website">
                  <input id="sf-website" type="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://…" />
                </Field>
                <Field label="Headquarters" htmlFor="sf-hq">
                  <input id="sf-hq" type="text" value={headquarters} onChange={(event) => setHeadquarters(event.target.value)} placeholder="e.g. Austin, TX" />
                </Field>
              </div>
            </Section>
            <Section title="Acquisition Criteria">
              <div className="form-grid two">
                <div className="form-field span-2">
                  <label htmlFor="sf-target-industries">Target Industries</label>
                  <input id="sf-target-industries" type="text" value={targetIndustriesText} onChange={(event) => setTargetIndustriesText(event.target.value)} placeholder="e.g. Healthcare Services, Manufacturing" />
                </div>
                <div className="form-field span-2">
                  <label htmlFor="sf-target-geographies">Target Geographies</label>
                  <input id="sf-target-geographies" type="text" value={targetGeographiesText} onChange={(event) => setTargetGeographiesText(event.target.value)} placeholder="e.g. Southeast US, Texas" />
                </div>
                <Field label="Target Revenue Min" htmlFor="sf-rev-min">
                  <input id="sf-rev-min" type="text" inputMode="decimal" value={targetRevenueMin} onChange={(event) => setTargetRevenueMin(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
                <Field label="Target Revenue Max" htmlFor="sf-rev-max">
                  <input id="sf-rev-max" type="text" inputMode="decimal" value={targetRevenueMax} onChange={(event) => setTargetRevenueMax(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
                <Field label="Target EBITDA Min" htmlFor="sf-ebitda-min">
                  <input id="sf-ebitda-min" type="text" inputMode="decimal" value={targetEbitdaMin} onChange={(event) => setTargetEbitdaMin(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
                <Field label="Target EBITDA Max" htmlFor="sf-ebitda-max">
                  <input id="sf-ebitda-max" type="text" inputMode="decimal" value={targetEbitdaMax} onChange={(event) => setTargetEbitdaMax(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
              </div>
              <p className="field-hint">Separate multiple industries or geographies with commas. What this fund is looking to buy — a still-searching fund doesn&apos;t have its own single Industry, just these targets.</p>
            </Section>
            <Section title="Endurance">
              <div className="form-grid two">
                <Field label="GAP Search Fund" htmlFor="sf-gap">
                  <select id="sf-gap" value={gapSearchFund ? "yes" : "no"} onChange={(event) => setGapSearchFund(event.target.value === "yes")}>
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </Field>
                <Field label="Commitment Status" htmlFor="sf-commitment">
                  <select id="sf-commitment" value={commitmentStatus} onChange={(event) => setCommitmentStatus(event.target.value as CommitmentStatus | "")}>
                    <option value="">Not set</option>
                    {(Object.keys(COMMITMENT_STATUS_LABELS) as CommitmentStatus[]).map((option) => <option key={option} value={option}>{COMMITMENT_STATUS_LABELS[option]}</option>)}
                  </select>
                </Field>
              </div>
            </Section>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Searchers are linked from the People page. Recording an acquisition (also on the Person side) is what links an operating company and moves this fund to Acquired.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : fund ? "Save changes" : "Create Search Fund"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
