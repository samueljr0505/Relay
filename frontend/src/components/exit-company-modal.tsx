"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { bulkExitOperatingCompanies, exitOperatingCompany } from "@/features/operating-companies/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { useActingTeamMember } from "@/features/people/view-preferences";

/** Records that one or more companies exited: the status, when, and — optionally — ending their
 * current operators and open board seats with the same date. Everything saves together or not at
 * all. Counts are given for a single company; for several they are left out and the wording stays
 * general. */
export default function ExitCompanyModal({
  companyIds,
  subtitle,
  operatorCount,
  boardSeatCount,
  onClose,
  onExited,
}: {
  companyIds: string[];
  subtitle: string;
  operatorCount: number | null;
  boardSeatCount: number | null;
  onClose: () => void;
  onExited: () => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [exitedOn, setExitedOn] = useState(localIsoDate());
  const hasOperators = operatorCount === null || operatorCount > 0;
  const hasSeats = boardSeatCount === null || boardSeatCount > 0;
  const [endOperators, setEndOperators] = useState(false);
  const [endBoardSeats, setEndBoardSeats] = useState(hasSeats);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const hasDate = Boolean(exitedOn);
  // A board seat with no end date is a current one, so ending seats needs a date.
  const seatsEnabled = hasDate && hasSeats;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const payload = {
        exited_on: exitedOn || null,
        end_operators: hasOperators && endOperators,
        end_board_seats: seatsEnabled && endBoardSeats,
        actor_id: actingTeamMemberId,
      };
      if (companyIds.length === 1) await exitOperatingCompany(companyIds[0], payload);
      else await bulkExitOperatingCompanies(companyIds, payload);
      onExited();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not mark this company as exited.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="exit-company-title" onClose={onClose}>
      <ModalHeader id="exit-company-title" title="Mark as Exited" subtitle={subtitle} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="ec-date">Exited On</label>
            <input id="ec-date" type="date" value={exitedOn} max={localIsoDate()} onChange={(event) => setExitedOn(event.target.value)} />
            <span className={form.fieldHint}>Clear the date if it isn&apos;t known.</span>
          </div>
          <div className={form.checkboxGroup}>
            <label className={form.checkboxOption}>
              <input type="checkbox" checked={hasOperators && endOperators} disabled={!hasOperators} onChange={(event) => setEndOperators(event.target.checked)} />
              <span>{!hasOperators ? "No current operators to end" : operatorCount === null ? "End current operators’ roles — they move to Former Operator" : `End ${operatorCount} current operator role${operatorCount === 1 ? "" : "s"} — they move to Former Operator`}</span>
            </label>
            <label className={form.checkboxOption}>
              <input type="checkbox" checked={seatsEnabled && endBoardSeats} disabled={!seatsEnabled} onChange={(event) => setEndBoardSeats(event.target.checked)} />
              <span>{!hasSeats ? "No open board seats to end" : !hasDate ? "Enter an exit date to end board seats" : boardSeatCount === null ? "End open board seats — kept in Board History" : `End ${boardSeatCount} open board seat${boardSeatCount === 1 ? "" : "s"} — kept in Board History`}</span>
            </label>
          </div>
          {companyIds.length > 1 && <p className={form.fieldHint}>All {companyIds.length} companies are marked exited together. If any can&apos;t be (for example one has already exited), none are changed.</p>}
          <p className={form.fieldHint}>By default operators are left as they are, so they can stay on after the company exits; end an individual role later with End Role. Ending a role keeps it in their history.</p>
          <p className={form.fieldHint}>Nothing is deleted. You can reactivate the company later and choose whether to restore the operators and seats ended here.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Mark as Exited"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
