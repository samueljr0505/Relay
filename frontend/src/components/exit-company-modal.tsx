"use client";

import { FormEvent, useEffect, useState } from "react";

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
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="exit-company-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="exit-company-title">Mark as Exited</h2><p className="modal-subtitle">{companyName}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-field">
              <label htmlFor="ec-date">Exited On</label>
              <input id="ec-date" type="date" value={exitedOn} max={localIsoDate()} onChange={(event) => setExitedOn(event.target.value)} />
              <span className="field-hint">Clear the date if it isn&apos;t known.</span>
            </div>
            <div className="checkbox-group">
              <label className="checkbox-option">
                <input type="checkbox" checked={endOperators} disabled={operatorCount === 0} onChange={(event) => setEndOperators(event.target.checked)} />
                <span>{operatorCount === 0 ? "No current operators to end" : `End ${operatorCount} current operator${operatorCount === 1 ? "" : "s"} — they become Former Operators`}</span>
              </label>
              <label className="checkbox-option">
                <input type="checkbox" checked={seatsEnabled && endBoardSeats} disabled={!seatsEnabled} onChange={(event) => setEndBoardSeats(event.target.checked)} />
                <span>{boardSeatCount === 0 ? "No open board seats to end" : !hasDate ? "Enter an exit date to end board seats" : `End ${boardSeatCount} open board seat${boardSeatCount === 1 ? "" : "s"} — kept in Board History`}</span>
              </label>
            </div>
            <p className="field-hint">Nothing is deleted. You can reactivate the company later; people and seats ended here keep their history.</p>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Mark as Exited"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
