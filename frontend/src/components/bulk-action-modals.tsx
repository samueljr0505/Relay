"use client";

import AddLeadsModal from "@/components/add-leads-modal";
import ExitCompanyModal from "@/components/exit-company-modal";
import ReactivateCompanyDialog from "@/components/reactivate-company-dialog";
import SetLeadSourceModal from "@/components/set-lead-source-modal";
import SetSectorModal from "@/components/set-sector-modal";
import { showToast } from "@/components/toast";
import { OperatingCompanyRecord } from "@/features/operating-companies/types";

export type BulkAction = "exit" | "reactivate" | "sector" | "add-leads" | "set-lead-source";

type Selection = { ids: string[]; clear: () => void };

/** The dialog for whichever bulk action is open on the ticked rows; it clears the ticks and refreshes the table when it finishes. */
export function BulkActionModals({ action, onClose, companies, people, companyRecords, actorId, refreshCompanies, refreshPeople }: {
  action: BulkAction | null;
  onClose: () => void;
  companies: Selection;
  people: Selection;
  companyRecords: OperatingCompanyRecord[];
  actorId: string | null;
  refreshCompanies: () => void;
  refreshPeople: () => void;
}) {
  const firstCompany = companyRecords.find((company) => company.organization_id === companies.ids[0]);
  const companyCount = companies.ids.length;
  const done = () => { refreshCompanies(); companies.clear(); };

  if (action === "exit") {
    return <ExitCompanyModal companyIds={companies.ids} subtitle={`${companyCount} selected ${companyCount === 1 ? "company" : "companies"}`} operatorCount={companyCount === 1 ? (firstCompany?.operators.length ?? null) : null} boardSeatCount={null} onClose={onClose} onExited={() => { done(); showToast("Marked as exited."); }} />;
  }
  if (action === "reactivate") {
    return <ReactivateCompanyDialog companyIds={companies.ids} companyName={firstCompany?.name ?? "This company"} actorId={actorId} onClose={onClose} onReactivated={() => { done(); showToast(companyCount === 1 ? "Company reactivated." : "Companies reactivated."); }} />;
  }
  if (action === "sector") {
    return <SetSectorModal companyIds={companies.ids} onClose={onClose} onSaved={(count) => { done(); showToast(`Sector updated on ${count} ${count === 1 ? "company" : "companies"}.`); }} />;
  }
  if (action === "add-leads") {
    return <AddLeadsModal personIds={people.ids} onClose={onClose} onSaved={(count) => { refreshPeople(); people.clear(); showToast(`Leads added to ${count} ${count === 1 ? "person" : "people"}.`); }} />;
  }
  if (action === "set-lead-source") {
    return <SetLeadSourceModal personIds={people.ids} onClose={onClose} onSaved={(count) => { refreshPeople(); people.clear(); showToast(`Lead source updated on ${count} ${count === 1 ? "person" : "people"}.`); }} />;
  }
  return null;
}
