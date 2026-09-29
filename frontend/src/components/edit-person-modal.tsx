"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

import {
  COUNTRIES,
  EMAIL_PATTERN,
  Field,
  isValidLinkedIn,
  LeadsPicker,
  MBA_SCHOOLS,
  normalizeLinkedIn,
  Section,
} from "@/components/person-form-shared";
import { updatePerson } from "@/features/people/api";
import { PersonRecord } from "@/features/people/types";

const LEAD_SOURCES = ["Stanford GSB Referral", "Harvard MBA ETA Conference", "Wharton Inbound", "Searcher Network", "Partner Referral", "Booth Alumni Network", "General Inbound"];

type EditPersonModalProps = {
  person: PersonRecord;
  onClose: () => void;
  onSaved: (person: PersonRecord) => void;
};

/**
 * Edits a person's own details. Their lifecycle stage, and the search fund or operating
 * company that goes with it, are changed separately through the "Stage" button — this modal
 * never touches `lifecycle`.
 */
export default function EditPersonModal({ person, onClose, onSaved }: EditPersonModalProps) {
  const firstNameRef = useRef<HTMLInputElement>(null);

  const [firstName, setFirstName] = useState(person.first_name);
  const [lastName, setLastName] = useState(person.last_name);
  const [email, setEmail] = useState(person.email ?? "");
  const [phone, setPhone] = useState(person.phone ?? "");
  const [linkedinUrl, setLinkedinUrl] = useState(person.linkedin_url ?? "");
  const [country, setCountry] = useState(person.country ?? "");
  const [mbaSchool, setMbaSchool] = useState(person.mba_school ?? "");
  const [graduationYear, setGraduationYear] = useState(person.graduation_year?.toString() ?? "");
  const [undergradSchool, setUndergradSchool] = useState(person.undergrad_school ?? "");
  const [leadSource, setLeadSource] = useState(person.lead_source ?? "");
  const [enduranceLeads, setEnduranceLeads] = useState<string[]>(person.endurance_leads ?? []);
  const [enduranceBacked, setEnduranceBacked] = useState(person.endurance_backed);
  const [prospectScore, setProspectScore] = useState<number | null>(person.prospect_score);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isProspect = person.lifecycle_stage === "prospect";

  useEffect(() => {
    firstNameRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function toggleLead(name: string) {
    setEnduranceLeads((current) => (current.includes(name) ? current.filter((lead) => lead !== name) : [...current, name]));
  }

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    if (!firstName.trim()) nextErrors.firstName = "First name is required.";
    if (!lastName.trim()) nextErrors.lastName = "Last name is required.";
    if (email.trim() && !EMAIL_PATTERN.test(email.trim())) nextErrors.email = "Enter a valid email address.";
    if (!isValidLinkedIn(linkedinUrl)) nextErrors.linkedinUrl = "Enter a valid LinkedIn URL.";
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    if (!validate()) return;
    setSubmitting(true);
    try {
      const saved = await updatePerson(person.id, {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        linkedin_url: normalizeLinkedIn(linkedinUrl),
        country: country.trim() || null,
        mba_school: mbaSchool.trim() || null,
        undergrad_school: undergradSchool.trim() || null,
        graduation_year: graduationYear ? Number(graduationYear) : null,
        lead_source: leadSource.trim() || null,
        endurance_leads: enduranceLeads.length ? enduranceLeads : null,
        endurance_backed: enduranceBacked,
        // Sending a score while not a prospect is refused; leaving it out never touches it.
        ...(isProspect ? { prospect_score: prospectScore } : {}),
      });
      onSaved(saved);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not save person.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="edit-person-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="edit-person-title">Edit Person</h2><p className="modal-subtitle">Update {person.first_name} {person.last_name}&rsquo;s details</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Basic Information">
              <div className="form-grid two">
                <Field label="First Name" htmlFor="ep-first" required error={errors.firstName}>
                  <input id="ep-first" ref={firstNameRef} type="text" value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="e.g. Sarah" required />
                </Field>
                <Field label="Last Name" htmlFor="ep-last" required error={errors.lastName}>
                  <input id="ep-last" type="text" value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="e.g. Chen" required />
                </Field>
                <Field label="Email" htmlFor="ep-email" error={errors.email}>
                  <input id="ep-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="sarah.chen@example.com" />
                </Field>
                <Field label="Phone" htmlFor="ep-phone">
                  <input id="ep-phone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="(555) 123-4567" />
                </Field>
                <Field label="LinkedIn URL" htmlFor="ep-linkedin" error={errors.linkedinUrl}>
                  <input id="ep-linkedin" type="text" value={linkedinUrl} onChange={(event) => setLinkedinUrl(event.target.value)} placeholder="linkedin.com/in/username" />
                </Field>
              </div>
            </Section>

            <Section title="ETA Profile">
              <div className="form-grid two">
                <Field label="Country" htmlFor="ep-country">
                  <input id="ep-country" type="text" list="ep-countries" value={country} onChange={(event) => setCountry(event.target.value)} placeholder="e.g. United States" />
                </Field>
                <Field label="Lead Source" htmlFor="ep-lead-source">
                  <input id="ep-lead-source" type="text" list="ep-lead-sources" value={leadSource} onChange={(event) => setLeadSource(event.target.value)} placeholder="e.g. Stanford GSB Referral" />
                </Field>
              </div>
              <div className="form-grid two">
                <Field label="Endurance Lead(s)" htmlFor="ep-leads">
                  <LeadsPicker id="ep-leads" selected={enduranceLeads} onToggle={toggleLead} />
                </Field>
                <Field label="Endurance Backed" htmlFor="ep-backed">
                  <div className="yes-no-toggle" id="ep-backed">
                    <button type="button" className={enduranceBacked ? "active" : ""} onClick={() => setEnduranceBacked(true)}>Yes</button>
                    <button type="button" className={!enduranceBacked ? "active" : ""} onClick={() => setEnduranceBacked(false)}>No</button>
                  </div>
                </Field>
              </div>
              {isProspect && (
                <Field label="Prospect Score" htmlFor="ep-score-0">
                  <div className="score-pills">
                    {[1, 2, 3, 4, 5].map((score, index) => (
                      <button type="button" id={index === 0 ? "ep-score-0" : undefined} key={score} className={`score-pill ${prospectScore === score ? "active" : ""}`} onClick={() => setProspectScore((current) => (current === score ? null : score))}>
                        {score}
                      </button>
                    ))}
                  </div>
                </Field>
              )}
            </Section>

            <Section title="Education">
              <div className="form-grid three">
                <div className="form-field span-2">
                  <label htmlFor="ep-mba">MBA School</label>
                  <input id="ep-mba" type="text" list="ep-mba-schools" value={mbaSchool} onChange={(event) => setMbaSchool(event.target.value)} placeholder="e.g. Stanford GSB, Harvard Business School, Wharton" />
                </div>
                <Field label="Graduation Year" htmlFor="ep-grad-year">
                  <input id="ep-grad-year" type="number" min={1950} max={2100} value={graduationYear} onChange={(event) => setGraduationYear(event.target.value)} placeholder="2024" />
                </Field>
                <div className="form-field span-3">
                  <label htmlFor="ep-undergrad">Undergrad School</label>
                  <input id="ep-undergrad" type="text" value={undergradSchool} onChange={(event) => setUndergradSchool(event.target.value)} placeholder="e.g. Princeton University (AB)" />
                </div>
              </div>
            </Section>
            {submitError && <p className="form-error">{submitError}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ To change lifecycle stage, search fund, or operating company, use Stage instead.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Save changes"}</button>
            </div>
          </div>
        </form>
      </section>
      <datalist id="ep-countries">{COUNTRIES.map((option) => <option key={option} value={option} />)}</datalist>
      <datalist id="ep-mba-schools">{MBA_SCHOOLS.map((option) => <option key={option} value={option} />)}</datalist>
      <datalist id="ep-lead-sources">{LEAD_SOURCES.map((option) => <option key={option} value={option} />)}</datalist>
    </div>
  );
}
