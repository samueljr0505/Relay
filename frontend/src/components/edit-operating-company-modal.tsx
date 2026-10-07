"use client";

import { FormEvent, useEffect, useState } from "react";

import { fetchSectors } from "@/features/operating-companies/api";
import { OrganizationRecord, updateOrganization } from "@/features/organizations/api";

export default function EditOperatingCompanyModal({
  company,
  onClose,
  onSaved,
}: {
  company: OrganizationRecord;
  onClose: () => void;
  onSaved: (company: OrganizationRecord) => void;
}) {
  const [name, setName] = useState(company.name);
  const [website, setWebsite] = useState(company.website ?? "");
  const [industry, setIndustry] = useState(company.industry ?? "");
  const [industryDetail, setIndustryDetail] = useState(company.industry_detail ?? "");
  const [sectors, setSectors] = useState<string[]>([]);
  const [headquartersCity, setHeadquartersCity] = useState(company.headquarters_city ?? "");
  const [headquartersStateRegion, setHeadquartersStateRegion] = useState(company.headquarters_state_region ?? "");
  const [headquartersCountry, setHeadquartersCountry] = useState(company.headquarters_country ?? "");
  const [status, setStatus] = useState(company.status ?? "active");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchSectors().then(setSectors).catch(() => setSectors([]));
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const updated = await updateOrganization(company.id, {
        name: name.trim(),
        website: website.trim() || null,
        industry: industry || null,
        industry_detail: industryDetail.trim() || null,
        headquarters_city: headquartersCity.trim() || null,
        headquarters_state_region: headquartersStateRegion.trim() || null,
        headquarters_country: headquartersCountry.trim() || null,
        status,
      });
      onSaved(updated);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this operating company.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="edit-company-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="edit-company-title">Edit Operating Company</h2></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field span-2">
                <label htmlFor="eoc-name">Company Name<span className="required-mark">*</span></label>
                <input id="eoc-name" type="text" value={name} onChange={(event) => setName(event.target.value)} required />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-industry">Sector</label>
                <select id="eoc-industry" value={industry} onChange={(event) => setIndustry(event.target.value)}>
                  <option value="">Not set</option>
                  {sectors.map((option) => <option key={option} value={option}>{option}</option>)}
                  {industry && !sectors.includes(industry) && <option value={industry}>{industry} (legacy)</option>}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="eoc-detail">Industry Detail</label>
                <input id="eoc-detail" type="text" value={industryDetail} onChange={(event) => setIndustryDetail(event.target.value)} placeholder="e.g. Commercial fire alarm inspection" maxLength={500} />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-website">Website</label>
                <input id="eoc-website" type="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://…" />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-status">Status</label>
                <select id="eoc-status" value={status} disabled={company.status !== "exited"} onChange={(event) => setStatus(event.target.value)}>
                  <option value="active">Active</option>
                  <option value="exited">Exited</option>
                  {status !== "active" && status !== "exited" && <option value={status}>{status}</option>}
                </select>
                {company.status !== "exited" && <span className="field-hint">To mark a company exited, use Mark as Exited on its page — it records the date and can end its operators and board seats.</span>}
              </div>
            </div>
            <div className="form-grid three">
              <div className="form-field">
                <label htmlFor="eoc-hq-city">City</label>
                <input id="eoc-hq-city" type="text" value={headquartersCity} onChange={(event) => setHeadquartersCity(event.target.value)} placeholder="e.g. Austin" />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-hq-state">State / Region</label>
                <input id="eoc-hq-state" type="text" value={headquartersStateRegion} onChange={(event) => setHeadquartersStateRegion(event.target.value)} placeholder="e.g. TX" />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-hq-country">Country</label>
                <input id="eoc-hq-country" type="text" value={headquartersCountry} onChange={(event) => setHeadquartersCountry(event.target.value)} placeholder="e.g. USA" />
              </div>
            </div>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save changes"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
