"use client";

import { useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import form from "@/components/ui/form.module.css";
import { bulkReactivateOperatingCompanies, reactivateOperatingCompany } from "@/features/operating-companies/api";

/** Puts one or several exited companies back to Active, optionally reversing what their exit ended. */
export default function ReactivateCompanyDialog({
  companyIds,
  companyName,
  actorId,
  onClose,
  onReactivated,
}: {
  companyIds: string[];
  /** Named in the message when a single company is reactivated. */
  companyName: string;
  actorId: string | null;
  onClose: () => void;
  onReactivated: () => void;
}) {
  const [restoreRoles, setRestoreRoles] = useState(true);
  const [error, setError] = useState("");
  const bulk = companyIds.length > 1;

  async function confirm() {
    setError("");
    try {
      if (bulk) await bulkReactivateOperatingCompanies(companyIds, restoreRoles, actorId);
      else await reactivateOperatingCompany(companyIds[0], restoreRoles, actorId);
      onClose();
      onReactivated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : bulk ? "Could not reactivate these companies." : "Could not reactivate this company.");
    }
  }

  return (
    <ConfirmDialog
      eyebrow="REACTIVATE"
      title={bulk ? `Reactivate ${companyIds.length} companies?` : `Reactivate ${companyName}?`}
      error={error}
      confirmLabel="Reactivate"
      confirmTone="neutral"
      onCancel={onClose}
      onConfirm={confirm}
      options={
        <div className={form.checkboxGroup}>
          <label className={form.checkboxOption}>
            <input type="checkbox" checked={restoreRoles} onChange={(event) => setRestoreRoles(event.target.checked)} />
            <span>Also restore the operators and board seats that ended with the exit</span>
          </label>
          <span className={form.fieldHint}>People who had already left on their own stay gone.</span>
        </div>
      }
    >
      {bulk ? `${companyIds.length} companies go` : `${companyName} goes`} back to Active and {bulk ? "their exit dates are" : "its exit date is"} cleared.
    </ConfirmDialog>
  );
}
