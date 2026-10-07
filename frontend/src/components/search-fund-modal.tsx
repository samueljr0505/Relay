"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";

import TagInput from "@/components/tag-input";
import { showToast } from "@/components/toast";
import { fetchPeople, transitionLifecycle } from "@/features/people/api";
import { PersonRecord } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";
import {
  COMMITMENT_STATUS_LABELS,
  FUND_STATUS_TONE,
  fundStatus,
  SEARCH_TYPE_LABELS,
  SearchFundFormValues,
  SearchFundRecord,
  SearchType,
} from "@/features/search-funds/types";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="form-section">
      <div className="form-section-head"><span>{title}</span><i /></div>
      {children}
    </div>
  );
}

function Field({ label, htmlFor, required, children }: { label: string; htmlFor: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="form-field">
      <label htmlFor={htmlFor}>{label}{required && <span className="required-mark">*</span>}</label>
      {children}
    </div>
  );
}

/** Longer-than-two-letter abbreviations that must stay uppercase ("Austin, TX, USA", not "Usa"). */
const COUNTRY_CODES = new Set(["USA", "UAE", "UK"]);

/** "AUSTIN, TX" / "austin, tx" -> "Austin, TX", regardless of how it was typed. Short (<=2 letter)
 * words are treated as state/country abbreviations and kept uppercase rather than title-cased. */
function titleCaseLocation(value: string): string {
  return value.replace(/[A-Za-z]+/g, (word) => (word.length <= 2 || COUNTRY_CODES.has(word.toUpperCase()) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()));
}

/** Strips comma thousands-separators before parsing, e.g. "10,000,000" -> 10000000. */
function parseAmount(text: string): number | null {
  const value = Number(text.replace(/,/g, "").trim());
  return text.trim() && Number.isFinite(value) ? value : null;
}

/** Formats digits with thousands commas as the user types, e.g. "10000000" -> "10,000,000". */
function formatWithCommas(text: string): string {
  const clean = text.replace(/[^\d.]/g, "");
  const dot = clean.indexOf(".");
  const wholePart = dot === -1 ? clean : clean.slice(0, dot);
  const decimalPart = dot === -1 ? "" : clean.slice(dot);
  return wholePart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + decimalPart;
}

type SearchFundModalProps = {
  /** Present when editing; absent when creating. */
  fund?: SearchFundRecord;
  /** All existing funds, for a same-name duplicate warning while creating. */
  existingFunds?: SearchFundRecord[];
  onClose: () => void;
  onSave: (values: SearchFundFormValues, organizationId?: string) => Promise<SearchFundRecord>;
  /** Opens an existing fund's own detail page instead of creating a new one. */
  onViewExisting?: (organizationId: string) => void;
  /** Called once, after any newly-selected searchers finish linking, to refresh the fund list a
   * second time — `onSave` itself refreshes right after creating the fund, before those links
   * exist yet, so without this the list/detail view would show a stale, searcher-less snapshot. */
  onFundChanged?: () => void;
};

export default function SearchFundModal({ fund, existingFunds, onClose, onSave, onViewExisting, onFundChanged }: SearchFundModalProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [actingTeamMemberId] = useActingTeamMember();
  const [name, setName] = useState(fund?.name ?? "");
  const [website, setWebsite] = useState(fund?.website ?? "");
  const [headquarters, setHeadquarters] = useState(fund?.headquarters ?? "");
  const [headquartersCity, setHeadquartersCity] = useState(fund?.headquarters_city ?? "");
  const [headquartersStateRegion, setHeadquartersStateRegion] = useState(fund?.headquarters_state_region ?? "");
  const [headquartersCountry, setHeadquartersCountry] = useState(fund?.headquarters_country ?? "");
  const [searchType, setSearchType] = useState<SearchType | "">(fund?.search_type ?? "");
  const [startDate, setStartDate] = useState(fund?.search_start_date ?? "");
  const [targetIndustries, setTargetIndustries] = useState<string[]>(fund?.target_industries ?? []);
  const [targetGeographies, setTargetGeographies] = useState<string[]>(fund?.target_geographies ?? []);
  const [targetRevenueMin, setTargetRevenueMin] = useState(formatWithCommas(fund?.target_revenue_min ?? ""));
  const [targetRevenueMax, setTargetRevenueMax] = useState(formatWithCommas(fund?.target_revenue_max ?? ""));
  const [targetEbitdaMin, setTargetEbitdaMin] = useState(formatWithCommas(fund?.target_ebitda_min ?? ""));
  const [targetEbitdaMax, setTargetEbitdaMax] = useState(formatWithCommas(fund?.target_ebitda_max ?? ""));
  const [gapSearchFund, setGapSearchFund] = useState(fund?.gap_search_fund ?? false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);

  // Searchers can only be linked here while creating: an existing fund's searchers already have
  // their own relationship (with history, stage, etc.) managed on the Overview page.
  const [searcherQuery, setSearcherQuery] = useState("");
  const [searcherResults, setSearcherResults] = useState<PersonRecord[]>([]);
  const [searchingSearchers, setSearchingSearchers] = useState(false);
  const [selectedSearchers, setSelectedSearchers] = useState<PersonRecord[]>([]);

  // Only while creating: warn on an exact (case-insensitive) name match instead of silently
  // allowing a second "Meridian Search Partners" or silently blocking a legitimate re-use.
  const possibleDuplicate = !fund
    ? existingFunds?.find((other) => other.name.trim().toLowerCase() === name.trim().toLowerCase())
    : undefined;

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

  useEffect(() => {
    if (fund || !searcherQuery.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears stale results when the search box is emptied
      setSearcherResults([]);
      return;
    }
    let cancelled = false;
    setSearchingSearchers(true);
    const controller = new AbortController();
    fetchPeople(1, 8, searcherQuery, "", "newest", controller.signal)
      .then((response) => { if (!cancelled) setSearcherResults(response.items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setSearchingSearchers(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [searcherQuery, fund]);

  function addSearcher(person: PersonRecord) {
    setSelectedSearchers((current) => (current.some((existing) => existing.id === person.id) ? current : [...current, person]));
    setSearcherQuery("");
  }

  function removeSearcher(personId: string) {
    setSelectedSearchers((current) => current.filter((person) => person.id !== personId));
  }

  async function saveFund() {
    setSubmitting(true);
    setError("");
    try {
      const saved = await onSave(
        {
          name,
          website: website.trim() || null,
          headquarters: headquarters.trim() ? titleCaseLocation(headquarters.trim()) : null,
          headquarters_city: headquartersCity.trim() || null,
          headquarters_state_region: headquartersStateRegion.trim() || null,
          headquarters_country: headquartersCountry.trim() || null,
          search_type: searchType || null,
          search_start_date: startDate || null,
          target_industries: targetIndustries,
          target_geographies: targetGeographies,
          target_revenue_min: parseAmount(targetRevenueMin),
          target_revenue_max: parseAmount(targetRevenueMax),
          target_ebitda_min: parseAmount(targetEbitdaMin),
          target_ebitda_max: parseAmount(targetEbitdaMax),
          gap_search_fund: gapSearchFund,
        },
        fund?.organization_id,
      );
      if (!fund && selectedSearchers.length > 0) {
        const failures: string[] = [];
        for (const person of selectedSearchers) {
          try {
            await transitionLifecycle(person.id, {
              stage: "searcher",
              organization_id: saved.organization_id,
              actor_id: actingTeamMemberId,
            });
          } catch (reason) {
            failures.push(`${person.first_name} ${person.last_name}${reason instanceof Error ? ` (${reason.message})` : ""}`);
          }
        }
        // The fund itself was already created successfully; a searcher failing to link (e.g.
        // they're already a searcher elsewhere) shouldn't block that or look like the save failed.
        if (failures.length > 0) {
          showToast(`Search fund created, but couldn't link: ${failures.join(", ")}`);
        }
        // onSave's own refresh already fired, before these links existed — refresh again now
        // that they're in, so the list/detail view doesn't show a stale, searcher-less snapshot.
        onFundChanged?.();
      }
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the search fund.");
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Search fund name is required.");
      return;
    }
    if (possibleDuplicate && !duplicateAcknowledged) return;
    await saveFund();
  }

  const title = fund ? "Edit Search Fund" : "Add Search Fund";

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="sf-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div>
            <h2 id="sf-title">{title}</h2>
            <p className="modal-subtitle">
              {fund ? "Update this search fund in the ETA CRM" : "Create a new search fund in the ETA CRM"}
              {fund && <> · <span className={`stage-pill ${FUND_STATUS_TONE[fundStatus(fund.phase)]}`}><i />{fundStatus(fund.phase)}</span></>}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleSubmit} className="add-person-form">
          <div className="add-person-body">
            <Section title="Search Fund">
              <div className="form-grid two">
                <div className="form-field span-2">
                  <label htmlFor="sf-name">Search Fund Name<span className="required-mark">*</span></label>
                  <input id="sf-name" ref={nameRef} type="text" value={name} onChange={(event) => { setName(event.target.value); setDuplicateAcknowledged(false); }} placeholder="e.g. Summit Search Partners" required />
                  {possibleDuplicate && !duplicateAcknowledged && (
                    <p className="form-warning">
                      &ldquo;{possibleDuplicate.name}&rdquo; may already exist.
                      <span className="form-warning-actions">
                        <button type="button" onClick={() => onViewExisting?.(possibleDuplicate.organization_id)}>View existing</button>
                        <button type="button" onClick={() => { setDuplicateAcknowledged(true); saveFund(); }} disabled={submitting}>Create anyway</button>
                      </span>
                    </p>
                  )}
                </div>
                <Field label="Search Fund Type" htmlFor="sf-type">
                  <select id="sf-type" value={searchType} onChange={(event) => setSearchType(event.target.value as SearchType | "")}>
                    <option value="">Not set</option>
                    {(Object.keys(SEARCH_TYPE_LABELS) as SearchType[]).map((type) => <option key={type} value={type}>{SEARCH_TYPE_LABELS[type]}</option>)}
                  </select>
                </Field>
                <Field label="Launch Date" htmlFor="sf-start">
                  <input id="sf-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
                </Field>
                <Field label="Website" htmlFor="sf-website">
                  <input id="sf-website" type="url" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://…" />
                </Field>
                <Field label="Headquarters" htmlFor="sf-hq">
                  <input id="sf-hq" type="text" value={headquarters} onChange={(event) => setHeadquarters(event.target.value)} placeholder="e.g. Austin, TX, or Remote" />
                </Field>
              </div>
              <div className="form-grid three">
                <Field label="City" htmlFor="sf-hq-city">
                  <input id="sf-hq-city" type="text" value={headquartersCity} onChange={(event) => setHeadquartersCity(event.target.value)} placeholder="e.g. Austin" />
                </Field>
                <Field label="State / Region" htmlFor="sf-hq-state">
                  <input id="sf-hq-state" type="text" value={headquartersStateRegion} onChange={(event) => setHeadquartersStateRegion(event.target.value)} placeholder="e.g. TX" />
                </Field>
                <Field label="Country" htmlFor="sf-hq-country">
                  <input id="sf-hq-country" type="text" value={headquartersCountry} onChange={(event) => setHeadquartersCountry(event.target.value)} placeholder="e.g. USA" />
                </Field>
              </div>
              <p className="field-hint">Fill in City/State/Country once you have them structured — they take over from the plain Headquarters text above once any is set.</p>
            </Section>
            <Section title="Acquisition Criteria">
              <div className="form-grid two">
                <div className="form-field span-2">
                  <label htmlFor="sf-target-industries">Target Industries</label>
                  <TagInput id="sf-target-industries" values={targetIndustries} onChange={setTargetIndustries} placeholder="e.g. Healthcare Services" />
                </div>
                <div className="form-field span-2">
                  <label htmlFor="sf-target-geographies">Target Geographies</label>
                  <TagInput id="sf-target-geographies" values={targetGeographies} onChange={setTargetGeographies} placeholder="e.g. Southeast US" />
                </div>
                <Field label="Target Revenue Min" htmlFor="sf-rev-min">
                  <input id="sf-rev-min" type="text" inputMode="decimal" value={targetRevenueMin} onChange={(event) => setTargetRevenueMin(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
                <Field label="Target Revenue Max" htmlFor="sf-rev-max">
                  <input id="sf-rev-max" type="text" inputMode="decimal" value={targetRevenueMax} onChange={(event) => setTargetRevenueMax(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
                <Field label="Target EBITDA Min" htmlFor="sf-ebitda-min">
                  <input id="sf-ebitda-min" type="text" inputMode="decimal" value={targetEbitdaMin} onChange={(event) => setTargetEbitdaMin(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
                <Field label="Target EBITDA Max" htmlFor="sf-ebitda-max">
                  <input id="sf-ebitda-max" type="text" inputMode="decimal" value={targetEbitdaMax} onChange={(event) => setTargetEbitdaMax(formatWithCommas(event.target.value))} placeholder="$" />
                </Field>
              </div>
              <p className="field-hint">Press Enter or comma to add each one. What this fund is looking to buy — a still-searching fund doesn&apos;t have its own single Industry, just these targets.</p>
            </Section>
            <Section title="Endurance">
              <div className="form-grid two">
                <Field label="GAP Search Fund" htmlFor="sf-gap">
                  <select id="sf-gap" value={gapSearchFund ? "yes" : "no"} onChange={(event) => setGapSearchFund(event.target.value === "yes")}>
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </Field>
              </div>
              {fund && (
                <p className="field-hint">
                  Commitment Status: {fund.commitment_status ? COMMITMENT_STATUS_LABELS[fund.commitment_status] : "Not set"} — set from Endurance&apos;s own investment record on the Search Capital &amp; Investors tab, not edited here.
                </p>
              )}
            </Section>
            <Section title="Searchers">
              {fund ? (
                <>
                  {fund.searchers.length > 0 ? (
                    <div className="add-searcher-results">
                      {fund.searchers.map((searcher) => (
                        <div className="add-searcher-row" key={searcher.person_id}>
                          <strong>{searcher.name}</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="field-hint">No searchers linked yet.</p>
                  )}
                  <p className="field-hint">Manage searchers — adding, removing, or recording an acquisition — from the Overview tab.</p>
                </>
              ) : (
                <>
                  <div className="form-field span-2">
                    <label htmlFor="sf-searcher-search">Add Searcher</label>
                    <input id="sf-searcher-search" type="text" value={searcherQuery} onChange={(event) => setSearcherQuery(event.target.value)} placeholder="Search by name…" />
                  </div>
                  {searcherQuery.trim() && (
                    <div className="add-searcher-results">
                      {searchingSearchers && <p className="footer-note">Searching…</p>}
                      {!searchingSearchers && searcherResults.length === 0 && <p className="footer-note">No matches.</p>}
                      {searcherResults.map((person) => {
                        const alreadySelected = selectedSearchers.some((selected) => selected.id === person.id);
                        return (
                          <div className="add-searcher-row" key={person.id}>
                            <strong>{person.first_name} {person.last_name}</strong>
                            <button type="button" className="light-action" disabled={alreadySelected} onClick={() => addSearcher(person)}>
                              {alreadySelected ? "Added" : "+ Add"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {selectedSearchers.length > 0 && (
                    <div className="summary-card-grid two">
                      {selectedSearchers.map((person) => (
                        <div className="relationship-card" key={person.id}>
                          <div className="relationship-card-head">
                            <span className="relationship-card-title">{person.first_name} {person.last_name}</span>
                            <span className="relationship-card-type">{selectedSearchers.length > 1 ? "Partner" : "Solo Searcher"}</span>
                          </div>
                          <button type="button" className="link-button" onClick={() => removeSearcher(person.id)}>Remove</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="field-hint">Optional — you can also link searchers later from the fund&apos;s Overview tab. Only an existing CRM person can be selected here; create a brand-new person from the People page first.</p>
                </>
              )}
            </Section>
            {error && <p className="form-error">{error}</p>}
          </div>
          <div className="add-person-footer">
            <span className="footer-note">ⓘ Recording an acquisition (on the Person side) is what links an operating company and moves this fund to Acquired.</span>
            <div className="modal-buttons">
              <button type="button" className="light-action" onClick={onClose}>Cancel</button>
              <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : fund ? "Save changes" : "Create Search Fund"}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
