"use client";

import { FormEvent, useState } from "react";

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
  const [headquarters, setHeadquarters] = useState(company.headquarters ?? "");
  const [status, setStatus] = useState(company.status ?? "active");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const updated = await updateOrganization(company.id, {
        name: name.trim(),
        website: website.trim() || null,
        industry: industry.trim() || null,
        headquarters: headquarters.trim() || null,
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
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="edit-company-title" onMouseDown={(event) => event.stopPropagation()}>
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
                <input id="eoc-industry" type="text" value={industry} onChange={(event) => setIndustry(event.target.value)} placeholder="e.g. Healthcare Services" />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-hq">Headquarters</label>
                <input id="eoc-hq" type="text" value={headquarters} onChange={(event) => setHeadquarters(event.target.value)} placeholder="e.g. Austin, TX" />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-website">Website</label>
                <input id="eoc-website" type="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://…" />
              </div>
              <div className="form-field">
                <label htmlFor="eoc-status">Status</label>
                <select id="eoc-status" value={status} onChange={(event) => setStatus(event.target.value)}>
                  <option value="active">Active</option>
                  <option value="exited">Exited</option>
                  {status !== "active" && status !== "exited" && <option value={status}>{status}</option>}
                </select>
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
