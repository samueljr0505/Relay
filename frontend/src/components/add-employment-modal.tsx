"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { Field, Section } from "@/components/person-form-shared";
import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { createEmployment, updateEmployment } from "@/features/people/api";
import { Employment } from "@/features/people/types";
import { cx } from "@/lib/cx";

type EmploymentModalProps = {
  personId: string;
  /** Present when editing an existing record instead of adding a new one. */
  employment?: Employment;
  onClose: () => void;
  onSaved: (employment: Employment) => void;
};

export default function EmploymentModal({ personId, employment, onClose, onSaved }: EmploymentModalProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const isEditing = Boolean(employment);
  const [employerName, setEmployerName] = useState(employment?.employer_name ?? "");
  const [title, setTitle] = useState(employment?.title ?? "");
  const [startsOn, setStartsOn] = useState(employment?.starts_on ?? "");
  const [endsOn, setEndsOn] = useState(employment?.ends_on ?? "");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setSubmitting(true);
    try {
      const payload = {
        employer_name: employerName.trim(),
        title: title.trim() || null,
        starts_on: startsOn || null,
        ends_on: endsOn || null,
      };
      const saved = employment ? await updateEmployment(employment.id, payload) : await createEmployment(personId, payload);
      onSaved(saved);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save this employment record.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal size="wide" labelledBy="employment-title" onClose={onClose}>
      <ModalHeader id="employment-title" title={isEditing ? "Edit Employment" : "Add Employment"} subtitle="A job outside the ETA lifecycle" onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <Section title="Details">
            <Field label="Employer" htmlFor="emp-name" required>
              <input id="emp-name" ref={nameRef} value={employerName} onChange={(event) => setEmployerName(event.target.value)} placeholder="e.g. McKinsey & Company" required />
            </Field>
            <Field label="Title" htmlFor="emp-title">
              <input id="emp-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Associate" />
            </Field>
            <div className={cx(form.grid, form.two)}>
              <Field label="Start Date" htmlFor="emp-start">
                <input id="emp-start" type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
              </Field>
              <Field label="End Date" htmlFor="emp-end">
                <input id="emp-end" type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
              </Field>
            </div>
          </Section>
          {submitError && <p className={form.formError}>{submitError}</p>}
        </ModalBody>
        <ModalFooter note="ⓘ Shows up in Employment History right away.">
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting || !employerName.trim()}>{submitting ? "Saving…" : isEditing ? "Save Changes" : "Add Employment"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
