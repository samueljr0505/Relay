"use client";

import { useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import form from "@/components/ui/form.module.css";
import { reactivateOperatingCompany } from "@/features/operating-companies/api";

/** Puts an exited company back to Active, optionally reversing what its exit ended. */
export default function ReactivateCompanyDialog({
  companyId,
  companyName,
  actorId,
  onClose,
  onReactivated,
}: {
  companyId: string;
  companyName: string;
  actorId: string | null;
  onClose: () => void;
  onReactivated: () => void;
}) {
  const [restoreRoles, setRestoreRoles] = useState(true);
  const [error, setError] = useState("");

  async function confirm() {
    setError("");
    try {
      await reactivateOperatingCompany(companyId, restoreRoles, actorId);
      onClose();
      onReactivated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reactivate this company.");
    }
  }

  return (
    <ConfirmDialog
      eyebrow="REACTIVATE"
      title="Reactivate this company?"
      error={error}
      confirmLabel="Reactivate"
      onCancel={onClose}
      onConfirm={confirm}
      options={
        <div className={form.checkboxGroup}>
          <label className={form.checkboxOption}>
            <input type="checkbox" checked={restoreRoles} onChange={(event) => setRestoreRoles(event.target.checked)} />
            <span>Also restore the operators and board seats that ended with the exit</span>
          </label>
        </div>
      }
    >
      {companyName} goes back to Active and its exit date is cleared. Restoring puts the operators who left with the company back in their role and reopens the board seats that ended on the exit date. People who had already left on their own stay gone.
    </ConfirmDialog>
  );
}
