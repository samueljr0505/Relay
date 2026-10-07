"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { createOperatingCompany, fetchSectors } from "@/features/operating-companies/api";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { SearchFundRecord } from "@/features/search-funds/types";

export default function AddOperatingCompanyModal({
  funds,
  onClose,
  onCreated,
}: {
  funds: SearchFundRecord[];
  onClose: () => void;
  /** Called once the company (and its acquisition, if any) is saved. */
  onCreated: () => void;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [actingTeamMemberId] = useActingTeamMember();
  const [name, setName] = useState("");
  const [sector, setSector] = useState("");
  const [sectors, setSectors] = useState<string[]>([]);
  const [industryDetail, setIndustryDetail] = useState("");
  const [status, setStatus] = useState("active");
  const [website, setWebsite] = useState("");
  const [headquartersCity, setHeadquartersCity] = useState("");
  const [headquartersStateRegion, setHeadquartersStateRegion] = useState("");
  const [headquartersCountry, setHeadquartersCountry] = useState("");
  const [fundId, setFundId] = useState("");
  const [acquiredOn, setAcquiredOn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // A search that already concluded without an acquisition can't acquire a company afterwards.
  const availableFunds = funds.filter((fund) => fund.phase !== "closed").sort((a, b) => a.name.localeCompare(b.name));

  useEffect(() => {
    nameRef.current?.focus();
    fetchSectors().then(setSectors).catch(() => setSectors([]));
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
    if (!name.trim()) {
      setError("Company name is required.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      // One request: the company and, if a fund is chosen, its acquisition succeed or fail together.
      await createOperatingCompany({
        name: name.trim(),
        sector: sector || null,
        industry_detail: industryDetail.trim() || null,
        website: website.trim() || null,
        headquarters_city: headquartersCity.trim() || null,
        headquarters_state_region: headquartersStateRegion.trim() || null,
        headquarters_country: headquartersCountry.trim() || null,
        status,
        search_fund_id: fundId || null,
        acquired_on: fundId ? acquiredOn || null : null,
        actor_id: actingTeamMemberId,
      });
      onCreated();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this company.");
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="add-company-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-company-title">Add Company</h2><p className="modal-subtitle">Create an operating company, optionally acquired by a search fund</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field span-2">
                <label htmlFor="aoc-name">Company Name<span className="required-mark">*</span></label>
                <input id="aoc-name" ref={nameRef} type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. ABC Fire & Safety Inc." />
              </div>
              <div className="form-field">
                <label htmlFor="aoc-sector">Sector</label>
                <select id="aoc-sector" value={sector} onChange={(event) => setSector(event.target.value)}>
                  <option value="">Not set</option>
                  {sectors.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="aoc-detail">Industry Detail</label>
                <input id="aoc-detail" type="text" value={industryDetail} onChange={(event) => setIndustryDetail(event.target.value)} placeholder="e.g. Commercial fire alarm inspection" maxLength={500} />
              </div>
              <div className="form-field">
                <label htmlFor="aoc-website">Website</label>
                <input id="aoc-website" type="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://…" />
              </div>
              <div className="form-field span-2">
                <label>Headquarters</label>
                <div className="form-grid three">
                  <input aria-label="City" type="text" value={headquartersCity} onChange={(event) => setHeadquartersCity(event.target.value)} placeholder="City" />
                  <input aria-label="State / Region" type="text" value={headquartersStateRegion} onChange={(event) => setHeadquartersStateRegion(event.target.value)} placeholder="State / Region" />
                  <input aria-label="Country" type="text" value={headquartersCountry} onChange={(event) => setHeadquartersCountry(event.target.value)} placeholder="Country" />
                </div>
              </div>
              <div className="form-field">
                <label htmlFor="aoc-status">Status</label>
                <select id="aoc-status" value={status} onChange={(event) => setStatus(event.target.value)}>
                  <option value="active">Active</option>
                  <option value="exited">Exited</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="aoc-fund">Acquired by Search Fund</label>
                <select id="aoc-fund" value={fundId} onChange={(event) => setFundId(event.target.value)}>
                  <option value="">Not acquired by a fund</option>
                  {availableFunds.map((fund) => <option key={fund.organization_id} value={fund.organization_id}>{fund.name}</option>)}
                </select>
              </div>
              {fundId && (
                <div className="form-field">
                  <label htmlFor="aoc-acquired">Acquired On</label>
                  <input id="aoc-acquired" type="date" value={acquiredOn} onChange={(event) => setAcquiredOn(event.target.value)} />
                  <span className="field-hint">Leave blank if the close date isn&apos;t known.</span>
                </div>
              )}
            </div>
            {fundId && (
              <p className="field-hint">This records the acquisition: the fund becomes Acquired, and any of its searchers still searching become operators of this company — a fund can&apos;t own a company while one of its searchers is still just searching.</p>
            )}
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Add Company"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
