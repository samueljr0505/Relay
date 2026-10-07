"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { createOrganization, OrganizationCreateExtras } from "@/features/organizations/api";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { addPortfolioCompany } from "@/features/search-funds/api";
import { SearchFundRecord } from "@/features/search-funds/types";

export default function AddOperatingCompanyModal({
  funds,
  onClose,
  onCreated,
}: {
  funds: SearchFundRecord[];
  onClose: () => void;
  /** Called as soon as the company exists, and again after the acquisition is recorded, so the
   * lists behind this modal never show a stale snapshot. */
  onCreated: () => void;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [actingTeamMemberId] = useActingTeamMember();
  const [name, setName] = useState("");
  const [sector, setSector] = useState("");
  const [website, setWebsite] = useState("");
  const [headquartersCity, setHeadquartersCity] = useState("");
  const [headquartersStateRegion, setHeadquartersStateRegion] = useState("");
  const [headquartersCountry, setHeadquartersCountry] = useState("");
  const [fundId, setFundId] = useState("");
  const [acquiredOn, setAcquiredOn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // Progress survives a failed step, so retrying never creates a second copy of the company.
  const [createdId, setCreatedId] = useState<string | null>(null);

  // A search that already concluded without an acquisition can't acquire a company afterwards.
  const availableFunds = funds.filter((fund) => fund.phase !== "closed").sort((a, b) => a.name.localeCompare(b.name));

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

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Company name is required.");
      return;
    }
    setSubmitting(true);
    setError("");
    let id = createdId;
    try {
      if (!id) {
        const extras: OrganizationCreateExtras = {};
        if (sector.trim()) extras.industry = sector.trim();
        if (website.trim()) extras.website = website.trim();
        if (headquartersCity.trim()) extras.headquarters_city = headquartersCity.trim();
        if (headquartersStateRegion.trim()) extras.headquarters_state_region = headquartersStateRegion.trim();
        if (headquartersCountry.trim()) extras.headquarters_country = headquartersCountry.trim();
        id = (await createOrganization(name.trim(), "operating_company", extras)).id;
        setCreatedId(id);
        onCreated();
      }
      if (fundId) {
        await addPortfolioCompany(fundId, { operating_company_id: id, effective_on: acquiredOn || null, actor_id: actingTeamMemberId });
        onCreated();
      }
      onClose();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Something went wrong.";
      setError(id ? `${name.trim()} was created, but not everything saved: ${message} Fix it and try again, or close this and finish from the company's page.` : message);
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="add-company-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-company-title">Add Company</h2><p className="modal-subtitle">Create an operating company, optionally acquired by a search fund</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field span-2">
                <label htmlFor="aoc-name">Company Name<span className="required-mark">*</span></label>
                <input id="aoc-name" ref={nameRef} type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. ABC Fire & Safety Inc." disabled={Boolean(createdId)} />
              </div>
              <div className="form-field">
                <label htmlFor="aoc-sector">Sector</label>
                <input id="aoc-sector" type="text" value={sector} onChange={(event) => setSector(event.target.value)} placeholder="e.g. Building Services" disabled={Boolean(createdId)} />
              </div>
              <div className="form-field">
                <label htmlFor="aoc-website">Website</label>
                <input id="aoc-website" type="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://…" disabled={Boolean(createdId)} />
              </div>
              <div className="form-field span-2">
                <label>Headquarters</label>
                <div className="form-grid three">
                  <input aria-label="City" type="text" value={headquartersCity} onChange={(event) => setHeadquartersCity(event.target.value)} placeholder="City" disabled={Boolean(createdId)} />
                  <input aria-label="State / Region" type="text" value={headquartersStateRegion} onChange={(event) => setHeadquartersStateRegion(event.target.value)} placeholder="State / Region" disabled={Boolean(createdId)} />
                  <input aria-label="Country" type="text" value={headquartersCountry} onChange={(event) => setHeadquartersCountry(event.target.value)} placeholder="Country" disabled={Boolean(createdId)} />
                </div>
              </div>
              <div className="form-field">
                <label htmlFor="aoc-fund">Search Fund</label>
                <select id="aoc-fund" value={fundId} onChange={(event) => setFundId(event.target.value)}>
                  <option value="">Not acquired by a fund</option>
                  {availableFunds.map((fund) => <option key={fund.organization_id} value={fund.organization_id}>{fund.name}</option>)}
                </select>
              </div>
              {fundId && (
                <div className="form-field">
                  <label htmlFor="aoc-acquired">Acquired On</label>
                  <input id="aoc-acquired" type="date" value={acquiredOn} onChange={(event) => setAcquiredOn(event.target.value)} />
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
              <button type="button" className="light-action" onClick={onClose}>{createdId ? "Close" : "Cancel"}</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : createdId ? "Retry" : "Add Company"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
