"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { transitionLifecycle } from "@/features/people/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { useActingTeamMember } from "@/features/people/view-preferences";

/** Ends someone's stretch as an operator. Nothing is deleted: it becomes a Former Operator period,
 * so the company's Operating History keeps the record. */
export default function EndOperatorRoleModal({
  personId,
  personName,
  companyId,
  companyName,
  onClose,
  onEnded,
}: {
  personId: string;
  personName: string;
  companyId: string;
  companyName: string;
  onClose: () => void;
  onEnded: () => void;
}) {
  const [actingTeamMemberId] = useActingTeamMember();
  const [endedOn, setEndedOn] = useState(localIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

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
      await transitionLifecycle(personId, {
        stage: "exited_operator",
        organization_id: companyId,
        effective_on: endedOn || null,
        actor_id: actingTeamMemberId,
      });
      onEnded();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not end this role.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="end-operator-title" onClose={onClose}>
      <ModalHeader id="end-operator-title" title="End Operator Role" subtitle={<>{personName} at {companyName}</>} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="eor-date">Role Ended</label>
            <input id="eor-date" type="date" value={endedOn} max={localIsoDate()} onChange={(event) => setEndedOn(event.target.value)} />
          </div>
          <p className={form.fieldHint}>They move to Former Operator. Their time as an operator stays in the company&apos;s Operating History.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "End Role"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
