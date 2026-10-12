"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { exitOperatingCompany } from "@/features/operating-companies/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { useActingTeamMember } from "@/features/people/view-preferences";

/** Records that a company exited: the status, when, and — optionally — ending its current
 * operators and open board seats with the same date. Everything saves together or not at all. */
export default function ExitCompanyModal({
  companyId,
  companyName,
  operatorCount,
  boardSeatCount,
  onClose,
  onExited,
}: {
  companyId: string;
  companyName: string;
  operatorCount: number;
  boardSeatCount: number;
  onClose: () => void;
  onExited: () => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [exitedOn, setExitedOn] = useState(localIsoDate());
  const [endOperators, setEndOperators] = useState(operatorCount > 0);
  const [endBoardSeats, setEndBoardSeats] = useState(boardSeatCount > 0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const hasDate = Boolean(exitedOn);
  // A board seat with no end date is a current one, so ending seats needs a date.
  const seatsEnabled = hasDate && boardSeatCount > 0;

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
      await exitOperatingCompany(companyId, {
        exited_on: exitedOn || null,
        end_operators: endOperators,
        end_board_seats: seatsEnabled && endBoardSeats,
        actor_id: actingTeamMemberId,
      });
      onExited();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not mark this company as exited.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="exit-company-title" onClose={onClose}>
      <ModalHeader id="exit-company-title" title="Mark as Exited" subtitle={companyName} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="ec-date">Exited On</label>
            <input id="ec-date" type="date" value={exitedOn} max={localIsoDate()} onChange={(event) => setExitedOn(event.target.value)} />
            <span className={form.fieldHint}>Clear the date if it isn&apos;t known.</span>
          </div>
          <div className={form.checkboxGroup}>
            <label className={form.checkboxOption}>
              <input type="checkbox" checked={endOperators} disabled={operatorCount === 0} onChange={(event) => setEndOperators(event.target.checked)} />
              <span>{operatorCount === 0 ? "No current operators to end" : `End ${operatorCount} current operator${operatorCount === 1 ? "" : "s"} — they become Former Operators`}</span>
            </label>
            <label className={form.checkboxOption}>
              <input type="checkbox" checked={seatsEnabled && endBoardSeats} disabled={!seatsEnabled} onChange={(event) => setEndBoardSeats(event.target.checked)} />
              <span>{boardSeatCount === 0 ? "No open board seats to end" : !hasDate ? "Enter an exit date to end board seats" : `End ${boardSeatCount} open board seat${boardSeatCount === 1 ? "" : "s"} — kept in Board History`}</span>
            </label>
          </div>
          <p className={form.fieldHint}>Nothing is deleted. You can reactivate the company later; people and seats ended here keep their history.</p>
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
