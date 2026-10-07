"use client";

import { FormEvent, useEffect, useState } from "react";

import { OrganizationRoleRecord, updateOrganizationRole } from "@/features/organizations/api";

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
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="edit-board-seat-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="edit-board-seat-title">Edit Board Seat</h2><p className="modal-subtitle">{role.person_name} at {companyName}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <div className="form-grid two">
              <div className="form-field span-2">
                <label htmlFor="ebs-title">Title</label>
                <input id="ebs-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Chair, Independent Director" />
              </div>
              <div className="form-field">
                <label htmlFor="ebs-start">Seat Started</label>
                <input id="ebs-start" type="date" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="ebs-end">Seat Ended</label>
                <input id="ebs-end" type="date" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
              </div>
            </div>
            <p className="field-hint">An end date retires the seat into Board History — the record is kept. Clear it to put them back on the board.</p>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save changes"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
