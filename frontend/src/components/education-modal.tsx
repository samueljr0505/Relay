"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import { Field, MBA_SCHOOLS, Section } from "@/components/person-form-shared";
import { createEducation, updateEducation } from "@/features/people/api";
import { DegreeType, Education } from "@/features/people/types";

const DEGREE_LABELS: Record<DegreeType, string> = {
  mba: "MBA",
  undergrad: "Undergraduate",
  other: "Other",
};

type EducationModalProps = {
  personId: string;
  /** Present when editing an existing record instead of adding a new one. */
  education?: Education;
  onClose: () => void;
  onSaved: (education: Education) => void;
};

export default function EducationModal({ personId, education, onClose, onSaved }: EducationModalProps) {
  const schoolRef = useRef<HTMLInputElement>(null);
  const isEditing = Boolean(education);
  const [degreeType, setDegreeType] = useState<DegreeType>(education?.degree_type ?? "other");
  const [school, setSchool] = useState(education?.school_name ?? "");
  const [graduationYear, setGraduationYear] = useState(education?.graduation_year ? String(education.graduation_year) : "");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    schoolRef.current?.focus();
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
      const saved = education
        ? await updateEducation(education.id, { school: school.trim(), graduation_year: graduationYear ? Number(graduationYear) : null })
        : await createEducation(personId, { degree_type: degreeType, school: school.trim(), graduation_year: graduationYear ? Number(graduationYear) : null });
      onSaved(saved);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save this education record.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide compact" role="dialog" aria-modal="true" aria-labelledby="education-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="education-title">{isEditing ? "Edit Education" : "Add Education"}</h2><p className="modal-subtitle">A degree on this person&rsquo;s record</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Details">
              <Field label="Degree" htmlFor="edu-degree" required>
                <select id="edu-degree" value={degreeType} onChange={(event) => setDegreeType(event.target.value as DegreeType)} disabled={isEditing} required>
                  {(Object.keys(DEGREE_LABELS) as DegreeType[]).map((type) => <option key={type} value={type}>{DEGREE_LABELS[type]}</option>)}
                </select>
              </Field>
              <Field label="School" htmlFor="edu-school" required>
                <input id="edu-school" ref={schoolRef} list="edu-school-options" value={school} onChange={(event) => setSchool(event.target.value)} placeholder="e.g. Wharton" required />
                <datalist id="edu-school-options">
                  {MBA_SCHOOLS.map((name) => <option key={name} value={name} />)}
                </datalist>
              </Field>
              <Field label="Graduation Year" htmlFor="edu-year">
                <input id="edu-year" type="number" min={1950} max={2100} value={graduationYear} onChange={(event) => setGraduationYear(event.target.value)} placeholder="e.g. 2024" />
              </Field>
            </Section>
            {submitError && <p className="form-error">{submitError}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Shows up on the Overview tab right away.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting || !school.trim()}>{submitting ? "Saving…" : isEditing ? "Save Changes" : "Add Education"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
