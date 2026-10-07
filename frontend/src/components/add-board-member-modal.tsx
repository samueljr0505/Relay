"use client";

import { useEffect, useRef, useState } from "react";

import { createOrganizationRole, OrganizationRoleRecord } from "@/features/organizations/api";
import { fetchPeople } from "@/features/people/api";
import { PersonRecord } from "@/features/people/types";

export default function AddBoardMemberModal({
  organizationId,
  companyName,
  currentBoardMemberIds,
  onClose,
  onAdded,
}: {
  organizationId: string;
  companyName: string;
  /** People who already hold an open-ended board seat here, so they can't be added twice. */
  currentBoardMemberIds: string[];
  onClose: () => void;
  onAdded: (role: OrganizationRoleRecord) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PersonRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const existingIds = new Set(currentBoardMemberIds);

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
      const role = await createOrganizationRole(organizationId, {
        person_id: person.id,
        role_type: "board_member",
        title: title.trim() || null,
        starts_at: startsAt || null,
        ends_at: null,
      });
      onAdded(role);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this board member.");
      setSubmittingId(null);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="stitch-modal wide" role="dialog" aria-modal="true" aria-labelledby="add-board-member-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-title">
          <div><h2 id="add-board-member-title">Add Board Member</h2><p className="modal-subtitle">Give an existing person a board seat at {companyName}</p></div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="add-person-body">
          <div className="form-grid two">
            <div className="form-field">
              <label htmlFor="abm-title">Title</label>
              <input id="abm-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Chair, Independent Director" />
            </div>
            <div className="form-field">
              <label htmlFor="abm-start">Seat Started</label>
              <input id="abm-start" type="date" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
            </div>
            <div className="form-field span-2">
              <label htmlFor="abm-search">Search People</label>
              <input id="abm-search" ref={searchRef} type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name…" />
            </div>
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="add-searcher-results">
            {searching && <p className="footer-note">Searching…</p>}
            {!searching && query.trim() && results.length === 0 && <p className="footer-note">No matches.</p>}
            {results.map((person) => {
              const alreadySeated = existingIds.has(person.id);
              return (
                <div className="add-searcher-row" key={person.id}>
                  <strong>{person.first_name} {person.last_name}</strong>
                  <button type="button" className="light-action" disabled={alreadySeated || submittingId === person.id} onClick={() => handleAdd(person)}>
                    {alreadySeated ? "Already on the board" : submittingId === person.id ? "Adding…" : "Add"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="add-person-footer">
          <span className="footer-note">Only people already in the CRM can be added — create them from the People page first.</span>
          <div className="modal-buttons">
            <button type="button" className="light-action" onClick={onClose}>Close</button>
          </div>
        </div>
      </section>
    </div>
  );
}
