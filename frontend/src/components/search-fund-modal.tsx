"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";

import OrgSelect from "@/components/org-select";
import { createOrganization, fetchOrganizations, OrganizationRecord } from "@/features/organizations/api";
import {
  COMMITMENT_STATUS_LABELS,
  CommitmentStatus,
  FUND_STATUSES,
  FundStatus,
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

function parseAmount(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() && Number.isFinite(value) ? value : null;
}

type SearchFundModalProps = {
  /** Present when editing; absent when creating. */
  fund?: SearchFundRecord;
  onClose: () => void;
  onSave: (values: SearchFundFormValues, organizationId?: string) => Promise<unknown>;
};

export default function SearchFundModal({ fund, onClose, onSave }: SearchFundModalProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(fund?.name ?? "");
  const [website, setWebsite] = useState(fund?.website ?? "");
  const [industry, setIndustry] = useState(fund?.industry ?? "");
  const [headquarters, setHeadquarters] = useState(fund?.headquarters ?? "");
  const [searchType, setSearchType] = useState<SearchType | "">(fund?.search_type ?? "");
  const [startDate, setStartDate] = useState(fund?.search_start_date ?? "");
  const [status, setStatus] = useState<FundStatus>(fund ? fundStatus(fund.phase) : "Searching");
  // The status select collapses several backend phases, so it is only sent once the user changes it.
  const [statusTouched, setStatusTouched] = useState(false);
  const [targetIndustriesText, setTargetIndustriesText] = useState((fund?.target_industries ?? []).join(", "));
  const [targetGeographiesText, setTargetGeographiesText] = useState((fund?.target_geographies ?? []).join(", "));
  const [targetRevenueMin, setTargetRevenueMin] = useState(fund?.target_revenue_min?.toString() ?? "");
  const [targetRevenueMax, setTargetRevenueMax] = useState(fund?.target_revenue_max?.toString() ?? "");
  const [targetEbitdaMin, setTargetEbitdaMin] = useState(fund?.target_ebitda_min?.toString() ?? "");
  const [targetEbitdaMax, setTargetEbitdaMax] = useState(fund?.target_ebitda_max?.toString() ?? "");
  const [gapSearchFund, setGapSearchFund] = useState(fund?.gap_search_fund ?? false);
  const [commitmentStatus, setCommitmentStatus] = useState<CommitmentStatus | "">(fund?.commitment_status ?? "");
  const [operatingCompanyId, setOperatingCompanyId] = useState(fund?.operating_company_id ?? "");
  // Seeded with the current child so the picker can show its name before the full list arrives.
  const [operatingCompanies, setOperatingCompanies] = useState<OrganizationRecord[]>(
    fund?.operating_company_id && fund.operating_company_name
      ? [{ id: fund.operating_company_id, name: fund.operating_company_name, organization_type: "operating_company" }]
      : [],
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    nameRef.current?.focus();
    fetchOrganizations("operating_company").then(setOperatingCompanies).catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleCreateOperatingCompany(companyName: string) {
    const organization = await createOrganization(companyName, "operating_company");
    setOperatingCompanies((current) => [...current, organization]);
    setOperatingCompanyId(organization.id);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Search fund name is required.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSave(
        {
          name,
          website: website.trim() || null,
          industry: industry.trim() || null,
          headquarters: headquarters.trim() || null,
          search_type: searchType || null,
          search_start_date: startDate || null,
          status: statusTouched ? status : null,
          target_industries: splitList(targetIndustriesText),
          target_geographies: splitList(targetGeographiesText),
          target_revenue_min: parseAmount(targetRevenueMin),
          target_revenue_max: parseAmount(targetRevenueMax),
          target_ebitda_min: parseAmount(targetEbitdaMin),
          target_ebitda_max: parseAmount(targetEbitdaMax),
          gap_search_fund: gapSearchFund,
          commitment_status: commitmentStatus || null,
          operating_company_id: operatingCompanyId || null,
        },
        fund?.organization_id,
      );
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the search fund.");
      setSubmitting(false);
    }
  }

  const title = fund ? "Edit Search Fund" : "Add Search Fund";

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="sf-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="sf-title">{title}</h2><p className="modal-subtitle">{fund ? "Update this search fund in the ETA CRM" : "Create a new search fund in the ETA CRM"}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Search Fund">
              <div className="form-grid two">
                <div className="form-field span-2">
                  <label htmlFor="sf-name">Search Fund Name<span className="required-mark">*</span></label>
                  <input id="sf-name" ref={nameRef} type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Summit Search Partners" required />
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
                <Field label="Status" htmlFor="sf-status">
                  <select id="sf-status" value={status} onChange={(event) => { setStatus(event.target.value as FundStatus); setStatusTouched(true); }}>
                    {FUND_STATUSES.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </Field>
                <Field label="Industry" htmlFor="sf-industry">
                  <input id="sf-industry" type="text" value={industry} onChange={(event) => setIndustry(event.target.value)} placeholder="e.g. Business Services" />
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
                  <input id="sf-rev-min" type="number" min={0} value={targetRevenueMin} onChange={(event) => setTargetRevenueMin(event.target.value)} placeholder="$" />
                </Field>
                <Field label="Target Revenue Max" htmlFor="sf-rev-max">
                  <input id="sf-rev-max" type="number" min={0} value={targetRevenueMax} onChange={(event) => setTargetRevenueMax(event.target.value)} placeholder="$" />
                </Field>
                <Field label="Target EBITDA Min" htmlFor="sf-ebitda-min">
                  <input id="sf-ebitda-min" type="number" min={0} value={targetEbitdaMin} onChange={(event) => setTargetEbitdaMin(event.target.value)} placeholder="$" />
                </Field>
                <Field label="Target EBITDA Max" htmlFor="sf-ebitda-max">
                  <input id="sf-ebitda-max" type="number" min={0} value={targetEbitdaMax} onChange={(event) => setTargetEbitdaMax(event.target.value)} placeholder="$" />
                </Field>
              </div>
              <p className="field-hint">Separate multiple industries or geographies with commas.</p>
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
            <Section title="Acquired Company">
              <div className="form-field">
                <label htmlFor="sf-opco">Operating Company</label>
                <OrgSelect
                  id="sf-opco"
                  organizations={operatingCompanies}
                  value={operatingCompanyId}
                  onChange={setOperatingCompanyId}
                  onCreate={handleCreateOperatingCompany}
                  placeholder="Select or search operating company…"
                  createLabel="Create"
                />
                <p className="field-hint">A search fund can own one operating company. Clear the field to unlink it.</p>
              </div>
            </Section>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Searchers are linked from the People page. Investors come from recorded investments.</span>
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
