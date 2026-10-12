"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { OrganizationRoleRecord, updateOrganizationRole } from "@/features/organizations/api";
import { cx } from "@/lib/cx";

export default function EditBoardSeatModal({
  role,
  companyName,
  onClose,
  onSaved,
}: {
  role: OrganizationRoleRecord;
  companyName: string;
  onClose: () => void;
  onSaved: (role: OrganizationRoleRecord) => void;
}) {
  const [title, setTitle] = useState(role.title ?? "");
  const [startsAt, setStartsAt] = useState(role.starts_at ?? "");
  const [endsAt, setEndsAt] = useState(role.ends_at ?? "");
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
      const saved = await updateOrganizationRole(role.id, {
        title: title.trim() || null,
        starts_at: startsAt || null,
        ends_at: endsAt || null,
      });
      onSaved(saved);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this board seat.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal size="wide" labelledBy="edit-board-seat-title" onClose={onClose}>
      <ModalHeader id="edit-board-seat-title" title="Edit Board Seat" subtitle={<>{role.person_name} at {companyName}</>} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={cx(form.grid, form.two)}>
            <div className={cx(form.field, form.span2)}>
              <label htmlFor="ebs-title">Title</label>
              <input id="ebs-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Chair, Independent Director" />
            </div>
            <div className={form.field}>
              <label htmlFor="ebs-start">Seat Started</label>
              <input id="ebs-start" type="date" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
            </div>
            <div className={form.field}>
              <label htmlFor="ebs-end">Seat Ended</label>
              <input id="ebs-end" type="date" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
            </div>
          </div>
          <p className={form.fieldHint}>An end date retires the seat into Board History — the record is kept. Clear it to put them back on the board.</p>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save changes"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
