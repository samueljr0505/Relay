"use client";

import { FormEvent, useEffect, useState } from "react";

import OrgSelect from "@/components/org-select";
import { createOrganization, fetchOrganizations, OrganizationRecord } from "@/features/organizations/api";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { addPortfolioCompany } from "@/features/search-funds/api";
import { SearchFundRecord } from "@/features/search-funds/types";

export default function AddPortfolioCompanyModal({
  fund,
  onClose,
  onAdded,
}: {
  fund: SearchFundRecord;
  onClose: () => void;
  onAdded: (fund: SearchFundRecord) => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [companies, setCompanies] = useState<OrganizationRecord[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [effectiveOn, setEffectiveOn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchOrganizations("operating_company").then(setCompanies).catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleCreateCompany(name: string) {
    const organization = await createOrganization(name, "operating_company");
    setCompanies((current) => [...current, organization]);
    setCompanyId(organization.id);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!companyId) {
      setError("Select or create the operating company.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await addPortfolioCompany(fund.organization_id, {
        operating_company_id: companyId,
        effective_on: effectiveOn || null,
        actor_id: actingTeamMemberId,
      });
      onAdded(updated);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this portfolio company.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide compact" role="dialog" aria-modal="true" aria-labelledby="add-portfolio-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-portfolio-title">Add Portfolio Company</h2><p className="modal-subtitle">Record another company {fund.name} has acquired</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-field">
              <label htmlFor="apc-company">Operating Company<span className="required-mark">*</span></label>
              <OrgSelect
                id="apc-company"
                organizations={companies}
                value={companyId}
                onChange={setCompanyId}
                onCreate={handleCreateCompany}
                placeholder="Select or search operating company…"
                createLabel="Create Operating Company"
              />
            </div>
            <div className="form-field">
              <label htmlFor="apc-date">Acquired On</label>
              <input id="apc-date" type="date" value={effectiveOn} onChange={(event) => setEffectiveOn(event.target.value)} />
            </div>
            <p className="field-hint">Any of {fund.name}&apos;s searchers still searching become operators of this company automatically — a fund can&apos;t own a company while one of its searchers is still just searching.</p>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Add Portfolio Company"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
