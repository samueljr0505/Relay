"use client";

import { useEffect, useRef, useState } from "react";

import { fetchPeople, transitionLifecycle } from "@/features/people/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { PersonRecord } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";

/** Makes an existing person an operator of the company, using the same lifecycle transition as
 * everywhere else. If they are a searcher, this is also what records their fund's acquisition. */
export default function AddOperatorModal({
  companyId,
  companyName,
  currentOperatorIds,
  onClose,
  onAdded,
}: {
  companyId: string;
  companyName: string;
  /** People already operating the company, so they can't be added twice. */
  currentOperatorIds: string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [actingTeamMemberId] = useActingTeamMember();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PersonRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [startedOn, setStartedOn] = useState("");
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const existingIds = new Set(currentOperatorIds);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!query.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears stale results when the search box is emptied
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const controller = new AbortController();
    fetchPeople(1, 8, query, "", "newest", controller.signal)
      .then((response) => { if (!cancelled) setResults(response.items); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setSearching(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [query]);

  async function handleAdd(person: PersonRecord) {
    setSubmittingId(person.id);
    setError("");
    try {
      await transitionLifecycle(person.id, {
        stage: "operator",
        organization_id: companyId,
        effective_on: startedOn || null,
        date_unknown: !startedOn,
        actor_id: actingTeamMemberId,
      });
      onAdded();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this operator.");
      setSubmittingId(null);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="add-operator-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-operator-title">Add Operator</h2><p className="modal-subtitle">Make an existing person an operator of {companyName}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="add-person-body">
          <div className="form-grid two">
            <div className="form-field">
              <label htmlFor="ao-start">Operator Since</label>
              <input id="ao-start" type="date" value={startedOn} max={localIsoDate()} onChange={(event) => setStartedOn(event.target.value)} />
              <span className="field-hint">Leave blank if the start date isn&apos;t known.</span>
            </div>
            <div className="form-field">
              <label htmlFor="ao-search">Search People</label>
              <input id="ao-search" ref={searchRef} type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name…" />
            </div>
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="add-searcher-results">
            {searching && <p className="footer-note">Searching…</p>}
            {!searching && query.trim() && results.length === 0 && <p className="footer-note">No matches.</p>}
            {results.map((person) => {
              const alreadyOperating = existingIds.has(person.id);
              return (
                <div className="add-searcher-row" key={person.id}>
                  <strong>{person.first_name} {person.last_name}</strong>
                  <button type="button" className="light-action" disabled={alreadyOperating || submittingId === person.id} onClick={() => handleAdd(person)}>
                    {alreadyOperating ? "Already an operator" : submittingId === person.id ? "Adding…" : "Add"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="add-person-footer">
          <span className="footer-note">If they&apos;re a searcher, this records their fund&apos;s acquisition of the company too.</span>
          <div className="modal-buttons">
            <button type="button" className="light-action" onClick={onClose}>Close</button>
          </div>
        </div>
      </section>
    </div>
  );
}
