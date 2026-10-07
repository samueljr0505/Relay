"use client";

import { FormEvent, useEffect, useState } from "react";

import OrgSelect from "@/components/org-select";
import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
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
    <Modal size="compact" labelledBy="add-portfolio-title" onClose={onClose}>
      <ModalHeader id="add-portfolio-title" title="Add Portfolio Company" subtitle={<>Record another company {fund.name} has acquired</>} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="apc-company">Operating Company<span className={form.requiredMark}>*</span></label>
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
          <div className={form.field}>
            <label htmlFor="apc-date">Acquired On</label>
            <input id="apc-date" type="date" value={effectiveOn} onChange={(event) => setEffectiveOn(event.target.value)} />
          </div>
          <p className={form.fieldHint}>Any of {fund.name}&apos;s searchers still searching become operators of this company automatically — a fund can&apos;t own a company while one of its searchers is still just searching.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Add Portfolio Company"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
