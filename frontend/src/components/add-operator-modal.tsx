"use client";

import { useEffect, useRef, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader, ModalNote } from "@/components/ui/modal";
import { addOperator } from "@/features/operating-companies/api";
import { fetchPeople } from "@/features/people/api";
import { localIsoDate } from "@/features/people/lifecycle";
import { PersonRecord } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { cx } from "@/lib/cx";

/** Makes an existing person an operator of the company. That only records the operator
 * relationship. A searcher is the exception worth a decision: their fund hasn't acquired the
 * company yet, so adding them is refused until the acquisition is explicitly confirmed here. */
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
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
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

  async function handleAdd(person: PersonRecord, recordAcquisition: boolean) {
    setSubmittingId(person.id);
    setError("");
    try {
      await addOperator(companyId, {
        person_id: person.id,
        started_on: startedOn || null,
        record_acquisition: recordAcquisition,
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
    <Modal size="wide" labelledBy="add-operator-title" onClose={onClose}>
      <ModalHeader id="add-operator-title" title="Add Operator" subtitle={`Make an existing person an operator of ${companyName}`} onClose={onClose} />
      <ModalForm onSubmit={(event) => event.preventDefault()}>
        <ModalBody>
          <div className={cx(form.grid, form.two)}>
            <div className={form.field}>
              <label htmlFor="ao-start">Operator Since</label>
              <input id="ao-start" type="date" value={startedOn} max={localIsoDate()} onChange={(event) => setStartedOn(event.target.value)} />
              <span className={form.fieldHint}>Leave blank if the start date isn&apos;t known.</span>
            </div>
            <div className={form.field}>
              <label htmlFor="ao-search">Person</label>
              <input id="ao-search" ref={searchRef} type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people..." />
            </div>
          </div>
          {error && <p className={form.formError}>{error}</p>}
          <div className={form.searchResults}>
            {searching && <ModalNote>Searching…</ModalNote>}
            {!searching && query.trim() && results.length === 0 && <ModalNote>No matches.</ModalNote>}
            {results.map((person) => {
              const alreadyOperating = existingIds.has(person.id);
              const isSearcher = person.lifecycle_stage === "searcher";
              const fundName = person.lifecycle.find((period) => period.is_current)?.organization_name ?? "their search fund";
              return (
                <div key={person.id}>
                  <div className={form.searchRow}>
                    <strong>{person.first_name} {person.last_name}</strong>
                    <button
                      type="button"
                      className="light-action"
                      disabled={alreadyOperating || submittingId === person.id}
                      onClick={() => (isSearcher ? setConfirmingId(person.id) : handleAdd(person, false))}
                    >
                      {alreadyOperating ? "Already an operator" : submittingId === person.id ? "Adding…" : "Add"}
                    </button>
                  </div>
                  {confirmingId === person.id && !alreadyOperating && (
                    <div className={form.confirmPanel}>
                      <p>
                        {person.first_name} is a searcher at {fundName}. Adding them as an operator of {companyName} also records {fundName}&apos;s
                        acquisition of {companyName}{startedOn ? ` on ${startedOn}` : " (date unknown)"}.
                      </p>
                      <div className={form.confirmActions}>
                        <button type="button" className="light-action" onClick={() => setConfirmingId(null)}>Cancel</button>
                        <button type="button" className="dark-action" disabled={submittingId === person.id} onClick={() => handleAdd(person, true)}>Record acquisition and add</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </ModalBody>
        <ModalFooter note="ⓘ This records the operator relationship only. A searcher's fund acquisition is recorded separately and needs your confirmation.">
          <button type="button" className="light-action" onClick={onClose}>Close</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
