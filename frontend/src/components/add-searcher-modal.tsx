"use client";

import { useEffect, useRef, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalHeader, ModalNote } from "@/components/ui/modal";
import { fetchPeople, transitionLifecycle } from "@/features/people/api";
import { PersonRecord } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { SearchFundRecord } from "@/features/search-funds/types";

const STAGE_LABEL: Record<string, string> = {
  prospect: "Prospect",
  searcher: "Searcher",
  operator: "Operator",
  exited_operator: "Exited Operator",
};

export default function AddSearcherModal({
  fund,
  onClose,
  onAdded,
  onCreateNew,
}: {
  fund: SearchFundRecord;
  onClose: () => void;
  onAdded: (person: PersonRecord) => void;
  onCreateNew: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PersonRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [actingTeamMemberId] = useActingTeamMember();
  const existingSearcherIds = new Set(fund.searchers.map((searcher) => searcher.person_id));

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
      const updated = await transitionLifecycle(person.id, {
        stage: "searcher",
        organization_id: fund.organization_id,
        actor_id: actingTeamMemberId,
      });
      onAdded(updated);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this person as a searcher.");
      setSubmittingId(null);
    }
  }

  return (
    <Modal size="compact" labelledBy="add-searcher-title" onClose={onClose}>
      <ModalHeader id="add-searcher-title" title="Add Searcher" subtitle={<>Link an existing person to {fund.name} as a searcher</>} onClose={onClose} />
      <ModalBody>
        <div className={form.field}>
          <label htmlFor="as-search">Search People</label>
          <input id="as-search" ref={searchRef} type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name…" />
        </div>
        {error && <p className={form.formError}>{error}</p>}
        <div className={form.searchResults}>
          {searching && <ModalNote>Searching…</ModalNote>}
          {!searching && query.trim() && results.length === 0 && <ModalNote>No matches.</ModalNote>}
          {results.map((person) => {
            const alreadyLinked = existingSearcherIds.has(person.id);
            return (
              <div className={form.searchRow} key={person.id}>
                <div>
                  <strong>{person.first_name} {person.last_name}</strong>
                  <ModalNote as="span"> · {person.lifecycle_stage ? STAGE_LABEL[person.lifecycle_stage] : "Unknown"}</ModalNote>
                </div>
                <button
                  type="button"
                  className="light-action"
                  disabled={alreadyLinked || submittingId === person.id}
                  onClick={() => handleAdd(person)}
                >
                  {alreadyLinked ? "Already linked" : submittingId === person.id ? "Adding…" : "Add"}
                </button>
              </div>
            );
          })}
        </div>
      </ModalBody>
      <ModalFooter note={<>Can&apos;t find them? <button type="button" className="link-button" onClick={onCreateNew}>+ Create New Person</button></>}>
        <button type="button" className="light-action" onClick={onClose}>Close</button>
      </ModalFooter>
    </Modal>
  );
}
