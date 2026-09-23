"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";

import Dropdown from "@/components/dropdown";
import OrgSelect from "@/components/org-select";
import { createPerson, NewPersonLifecycle } from "@/features/people/api";
import { LifecycleStage, PersonRecord } from "@/features/people/types";
import { createOrganization, fetchOrganizations, OrganizationRecord } from "@/features/organizations/api";

type Stage = LifecycleStage;

const STAGE_TABS: { value: Stage; label: string; tone: string }[] = [
  { value: "prospect", label: "Prospect", tone: "prospect" },
  { value: "searcher", label: "Searcher", tone: "searcher" },
  { value: "operator", label: "Operator", tone: "operator" },
  { value: "exited_operator", label: "Exited", tone: "exited" },
];

const LEAD_SOURCES = ["Stanford GSB Referral", "Harvard MBA ETA Conference", "Wharton Inbound", "Searcher Network", "Partner Referral", "Booth Alumni Network", "General Inbound"];
const MBA_SCHOOLS = ["Stanford GSB", "Harvard Business School", "Wharton", "Kellogg (Northwestern)", "Booth (Chicago)", "Columbia Business School", "MIT Sloan", "Tuck (Dartmouth)"];
const COUNTRIES = ["United States", "United Kingdom", "Canada", "Germany", "France", "Spain"];
/** No employee/user model exists yet, so the assignable Endurance team is this fixed roster (matches the
 * fictional team members already used as flavor text elsewhere in the app, e.g. the Search Fund pages). */
const ENDURANCE_ROSTER = [
  { name: "Alex Vance", initials: "AV" },
  { name: "Claire Sterling", initials: "CS" },
  { name: "Jordan Reed", initials: "JR" },
  { name: "Sarah Jenkins", initials: "SJ" },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeLinkedIn(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isValidLinkedIn(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return /^(https?:\/\/)?([\w-]+\.)*linkedin\.com\/.+/i.test(trimmed);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="form-section">
      <div className="form-section-head"><span>{title}</span><i /></div>
      {children}
    </div>
  );
}

function Field({ label, htmlFor, required, error, children }: { label: string; htmlFor: string; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className="form-field">
      <label htmlFor={htmlFor}>{label}{required && <span className="required-mark">*</span>}</label>
      {children}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

export default function AddPersonModal({ onClose, onCreated }: { onClose: () => void; onCreated: (person: PersonRecord) => void }) {
  const firstNameRef = useRef<HTMLInputElement>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [stage, setStage] = useState<Stage>("prospect");
  const [prospectScore, setProspectScore] = useState<number | null>(null);
  const [leadSource, setLeadSource] = useState("");
  const [country, setCountry] = useState("");
  const [enduranceLeads, setEnduranceLeads] = useState<string[]>([]);
  const [searchFundId, setSearchFundId] = useState("");
  const [operatingCompanyId, setOperatingCompanyId] = useState("");
  const [enduranceBacked, setEnduranceBacked] = useState(false);
  const [mbaSchool, setMbaSchool] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [undergradSchool, setUndergradSchool] = useState("");

  const [searchFunds, setSearchFunds] = useState<OrganizationRecord[]>([]);
  const [operatingCompanies, setOperatingCompanies] = useState<OrganizationRecord[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    firstNameRef.current?.focus();
    fetchOrganizations("search_fund").then(setSearchFunds).catch(() => undefined);
    fetchOrganizations("operating_company").then(setOperatingCompanies).catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleCreateOrg(type: "search_fund" | "operating_company", name: string) {
    const organization = await createOrganization(name, type);
    if (type === "search_fund") {
      setSearchFunds((current) => [...current, organization]);
      setSearchFundId(organization.id);
    } else {
      setOperatingCompanies((current) => [...current, organization]);
      setOperatingCompanyId(organization.id);
    }
  }

  function toggleLead(name: string) {
    setEnduranceLeads((current) => (current.includes(name) ? current.filter((lead) => lead !== name) : [...current, name]));
  }

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    if (!firstName.trim()) nextErrors.firstName = "First name is required.";
    if (!lastName.trim()) nextErrors.lastName = "Last name is required.";
    if (email.trim() && !EMAIL_PATTERN.test(email.trim())) nextErrors.email = "Enter a valid email address.";
    if (!isValidLinkedIn(linkedinUrl)) nextErrors.linkedinUrl = "Enter a valid LinkedIn URL.";
    // Mirrors the backend rule: every stage after prospect is tied to an organization.
    if (stage === "searcher" && !searchFundId) nextErrors.organization = "Select the search fund.";
    if ((stage === "operator" || stage === "exited_operator") && !operatingCompanyId) nextErrors.organization = "Select the operating company.";
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    if (!validate()) return;
    const lifecycle: NewPersonLifecycle =
      stage === "prospect" ? { stage, prospect_score: prospectScore }
      : stage === "searcher" ? { stage, organization_id: searchFundId }
      // The optional search fund becomes an earlier, closed searcher period in the person's history.
      : { stage, organization_id: operatingCompanyId, search_fund_id: searchFundId || null };
    setSubmitting(true);
    try {
      const person = await createPerson({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim() || null,
        linkedin_url: normalizeLinkedIn(linkedinUrl),
        lifecycle,
        country: country.trim() || null,
        endurance_leads: enduranceLeads.length ? enduranceLeads : null,
        mba_school: mbaSchool.trim() || null,
        undergrad_school: undergradSchool.trim() || null,
        graduation_year: graduationYear ? Number(graduationYear) : null,
        lead_source: stage === "prospect" ? (leadSource.trim() || null) : null,
        endurance_backed: stage === "operator" ? enduranceBacked : false,
      });
      onCreated(person);
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not create person.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="add-person-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-person-title">Add Person</h2><p className="modal-subtitle">Create a new person in the ETA CRM</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Basic Information">
              <div className="form-grid two">
                <Field label="First Name" htmlFor="ap-first" required error={errors.firstName}>
                  <input id="ap-first" ref={firstNameRef} type="text" value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="e.g. Sarah" required />
                </Field>
                <Field label="Last Name" htmlFor="ap-last" required error={errors.lastName}>
                  <input id="ap-last" type="text" value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="e.g. Chen" required />
                </Field>
                <Field label="Email" htmlFor="ap-email" error={errors.email}>
                  <input id="ap-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="sarah.chen@example.com" />
                </Field>
                <Field label="LinkedIn URL" htmlFor="ap-linkedin" error={errors.linkedinUrl}>
                  <input id="ap-linkedin" type="text" value={linkedinUrl} onChange={(event) => setLinkedinUrl(event.target.value)} placeholder="linkedin.com/in/username" />
                </Field>
              </div>
            </Section>

            <Section title="ETA Profile">
              <Field label="Lifecycle Stage" htmlFor="ap-stage-tabs" required>
                <div className="stage-tabs" id="ap-stage-tabs" role="radiogroup" aria-label="Lifecycle Stage">
                  {STAGE_TABS.map((tab) => (
                    <button type="button" key={tab.value} role="radio" aria-checked={stage === tab.value} className={`stage-tab ${tab.tone} ${stage === tab.value ? "active" : ""}`} onClick={() => setStage(tab.value)}>
                      <i />{tab.label}
                    </button>
                  ))}
                </div>
              </Field>

              <div className="dynamic-fields-box">
                {stage === "prospect" && (
                  <>
                    <div className="form-grid two">
                      <Field label="Prospect Score" htmlFor="ap-score-0">
                        <div className="score-pills">
                          {[1, 2, 3, 4, 5].map((score, index) => (
                            <button type="button" id={index === 0 ? "ap-score-0" : undefined} key={score} className={`score-pill ${prospectScore === score ? "active" : ""}`} onClick={() => setProspectScore((current) => (current === score ? null : score))}>
                              {score}
                            </button>
                          ))}
                        </div>
                      </Field>
                      <Field label="Lead Source" htmlFor="ap-lead-source">
                        <select id="ap-lead-source" value={leadSource} onChange={(event) => setLeadSource(event.target.value)}>
                          <option value="">Select a source…</option>
                          {LEAD_SOURCES.map((source) => <option key={source} value={source}>{source}</option>)}
                        </select>
                      </Field>
                    </div>
                    <div className="form-grid two">
                      <Field label="Country" htmlFor="ap-country">
                        <input id="ap-country" type="text" list="ap-countries" value={country} onChange={(event) => setCountry(event.target.value)} placeholder="e.g. United States" />
                      </Field>
                      <Field label="Endurance Lead(s)" htmlFor="ap-leads">
                        <LeadsPicker id="ap-leads" selected={enduranceLeads} onToggle={toggleLead} />
                      </Field>
                    </div>
                  </>
                )}

                {stage === "searcher" && (
                  <div className="form-grid two">
                    <div className="form-field span-2">
                      <div className="field-head"><label htmlFor="ap-search-fund">Search Fund<span className="required-mark">*</span></label></div>
                      <OrgSelect id="ap-search-fund" organizations={searchFunds} value={searchFundId} onChange={setSearchFundId} onCreate={(name) => handleCreateOrg("search_fund", name)} placeholder="Select or search fund…" createLabel="Create Search Fund" />
                      {errors.organization && <p className="field-error">{errors.organization}</p>}
                    </div>
                    <Field label="Country" htmlFor="ap-country-searcher">
                      <input id="ap-country-searcher" type="text" list="ap-countries" value={country} onChange={(event) => setCountry(event.target.value)} placeholder="e.g. United States" />
                    </Field>
                    <Field label="Endurance Lead(s)" htmlFor="ap-leads-searcher">
                      <LeadsPicker id="ap-leads-searcher" selected={enduranceLeads} onToggle={toggleLead} />
                    </Field>
                  </div>
                )}

                {stage === "operator" && (
                  <div className="form-grid two">
                    <div className="form-field span-2">
                      <div className="field-head"><label htmlFor="ap-opco">Operating Company<span className="required-mark">*</span></label></div>
                      <OrgSelect id="ap-opco" organizations={operatingCompanies} value={operatingCompanyId} onChange={setOperatingCompanyId} onCreate={(name) => handleCreateOrg("operating_company", name)} placeholder="Select operating company…" createLabel="Create Operating Company" />
                      {errors.organization && <p className="field-error">{errors.organization}</p>}
                    </div>
                    <Field label="Search Fund" htmlFor="ap-search-fund-op">
                      <OrgSelect id="ap-search-fund-op" organizations={searchFunds} value={searchFundId} onChange={setSearchFundId} onCreate={(name) => handleCreateOrg("search_fund", name)} placeholder="Select or search fund…" createLabel="Create Search Fund" />
                    </Field>
                    <Field label="Country" htmlFor="ap-country-op">
                      <input id="ap-country-op" type="text" list="ap-countries" value={country} onChange={(event) => setCountry(event.target.value)} placeholder="e.g. United States" />
                    </Field>
                    <Field label="Endurance Backed Operator" htmlFor="ap-backed">
                      <div className="yes-no-toggle" id="ap-backed">
                        <button type="button" className={enduranceBacked ? "active" : ""} onClick={() => setEnduranceBacked(true)}>Yes</button>
                        <button type="button" className={!enduranceBacked ? "active" : ""} onClick={() => setEnduranceBacked(false)}>No</button>
                      </div>
                    </Field>
                    <Field label="Endurance Lead(s)" htmlFor="ap-leads-op">
                      <LeadsPicker id="ap-leads-op" selected={enduranceLeads} onToggle={toggleLead} />
                    </Field>
                  </div>
                )}

                {stage === "exited_operator" && (
                  <div className="form-grid two">
                    <Field label="Operating Company" htmlFor="ap-opco-exited" required error={errors.organization}>
                      <OrgSelect id="ap-opco-exited" organizations={operatingCompanies} value={operatingCompanyId} onChange={setOperatingCompanyId} onCreate={(name) => handleCreateOrg("operating_company", name)} placeholder="Select operating company…" createLabel="Create Operating Company" />
                    </Field>
                    <Field label="Search Fund" htmlFor="ap-search-fund-exited">
                      <OrgSelect id="ap-search-fund-exited" organizations={searchFunds} value={searchFundId} onChange={setSearchFundId} onCreate={(name) => handleCreateOrg("search_fund", name)} placeholder="Select or search fund…" createLabel="Create Search Fund" />
                    </Field>
                    <Field label="Country" htmlFor="ap-country-exited">
                      <input id="ap-country-exited" type="text" list="ap-countries" value={country} onChange={(event) => setCountry(event.target.value)} placeholder="e.g. United States" />
                    </Field>
                    <Field label="Endurance Lead(s)" htmlFor="ap-leads-exited">
                      <LeadsPicker id="ap-leads-exited" selected={enduranceLeads} onToggle={toggleLead} />
                    </Field>
                  </div>
                )}
              </div>
            </Section>

            <Section title="Education">
              <div className="form-grid three">
                <div className="form-field span-2">
                  <label htmlFor="ap-mba">MBA School</label>
                  <input id="ap-mba" type="text" list="ap-mba-schools" value={mbaSchool} onChange={(event) => setMbaSchool(event.target.value)} placeholder="e.g. Stanford GSB, Harvard Business School, Wharton" />
                </div>
                <Field label="Graduation Year" htmlFor="ap-grad-year">
                  <input id="ap-grad-year" type="number" min={1950} max={2100} value={graduationYear} onChange={(event) => setGraduationYear(event.target.value)} placeholder="2024" />
                </Field>
                <div className="form-field span-3">
                  <label htmlFor="ap-undergrad">Undergrad School</label>
                  <input id="ap-undergrad" type="text" value={undergradSchool} onChange={(event) => setUndergradSchool(event.target.value)} placeholder="e.g. Princeton University (AB)" />
                </div>
              </div>
            </Section>
            {submitError && <p className="form-error">{submitError}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Additional records and notes can be completed on the detail page.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Creating…" : "Create Person"}</button>
            </div>
          </div>
        </form>
      </section>
      <datalist id="ap-countries">{COUNTRIES.map((option) => <option key={option} value={option} />)}</datalist>
      <datalist id="ap-mba-schools">{MBA_SCHOOLS.map((option) => <option key={option} value={option} />)}</datalist>
    </div>
  );
}

function LeadsPicker({ id, selected, onToggle }: { id: string; selected: string[]; onToggle: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const available = ENDURANCE_ROSTER.filter((lead) => !selected.includes(lead.name));
  return (
    <div className="leads-picker" id={id}>
      {selected.map((name) => {
        const lead = ENDURANCE_ROSTER.find((entry) => entry.name === name);
        return (
          <span className="lead-chip" key={name}>
            <span className="lead-avatar">{lead?.initials ?? name.slice(0, 2).toUpperCase()}</span>
            {name}
            <button type="button" onClick={() => onToggle(name)} aria-label={`Remove ${name}`}>×</button>
          </span>
        );
      })}
      <Dropdown open={open} onToggle={() => setOpen((current) => !current)} onDismiss={() => setOpen(false)} label={<>+ Add lead</>}>
        {available.length === 0 && <p className="menu-heading">Everyone is already added.</p>}
        {available.map((lead) => (
          <button type="button" key={lead.name} onClick={() => { onToggle(lead.name); setOpen(false); }}>
            <span className="lead-avatar">{lead.initials}</span>{lead.name}
          </button>
        ))}
      </Dropdown>
    </div>
  );
}
