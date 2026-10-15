"use client";

import { useEffect, useState } from "react";

import { bulkDeletePeople, deletePerson, fetchPeople, PeopleSort, savePerson } from "./api";
import { PeopleResponse, PersonFormValues, PersonRecord } from "./types";

export const PEOPLE_PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
export const PEOPLE_PAGE_SIZE = PEOPLE_PAGE_SIZE_OPTIONS[0];

const EMPTY_RESPONSE: PeopleResponse = { items: [], total: 0, lifecycle_counts: {}, page: 1, page_size: PEOPLE_PAGE_SIZE, has_next: false };

function adjustCount(counts: Record<string, number>, stage: string | null, delta: number) {
  if (!stage) return counts;
  return { ...counts, [stage]: Math.max(0, (counts[stage] ?? 0) + delta) };
}

function lastPageFor(total: number, pageSize: number) {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Mirrors the backend list filters so an optimistic insert only happens when the record belongs in the current view. */
function matchesActiveFilters(person: PersonRecord, query: string, lifecycleStage: string, missingDates: boolean) {
  // Whether a new person has unknown stage dates is for the server to say.
  if (missingDates) return false;
  if (lifecycleStage && person.lifecycle_stage !== lifecycleStage) return false;
  const search = query.trim().toLowerCase();
  if (!search) return true;
  return [person.first_name, person.last_name, person.email, person.mba_school, person.country].some((field) =>
    field?.toLowerCase().includes(search),
  );
}

export function usePeople(query: string, lifecycleStage: string, sort: PeopleSort, pageSize: number = PEOPLE_PAGE_SIZE, missingDates = false) {
  const [response, setResponse] = useState<PeopleResponse>(EMPTY_RESPONSE);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchPeople(page, pageSize, query, lifecycleStage, sort, controller.signal, missingDates)
      .then((next) => {
        setResponse(next);
        setError("");
      })
      .catch((reason: unknown) => {
        if (reason instanceof Error && reason.name !== "AbortError") setError(reason.message);
      });
    return () => controller.abort();
  }, [lifecycleStage, missingDates, page, pageSize, query, refreshToken, sort]);

  function refresh() {
    setRefreshToken((token) => token + 1);
  }

  async function save(values: PersonFormValues, personId?: string) {
    return savePerson(values, personId);
  }

  /**
   * Shows a freshly created person without waiting for a refetch. The record only lands on the
   * current page when the active sort puts it there, so anything else moves to the page it belongs
   * on (which refetches) or refreshes the facet counts.
   */
  function add(person: PersonRecord) {
    if (!matchesActiveFilters(person, query, lifecycleStage, missingDates)) {
      refresh();
      return;
    }
    // Newest-first puts the record at the top of page 1; oldest-first puts it at the end of the last page.
    const destinationPage = sort === "newest" ? 1 : lastPageFor(response.total + 1, pageSize);
    if (destinationPage !== page) {
      setPage(destinationPage);
      return;
    }
    setResponse((current) => ({
      ...current,
      // Trimming keeps the page at its size; the displaced record moves to the next page.
      items: sort === "newest" ? [person, ...current.items].slice(0, pageSize) : [...current.items, person],
      total: current.total + 1,
      lifecycle_counts: adjustCount(current.lifecycle_counts, person.lifecycle_stage, 1),
      has_next: current.page * pageSize < current.total + 1,
    }));
  }

  async function remove(personIds: string[]) {
    if (personIds.length === 1) await deletePerson(personIds[0]);
    else await bulkDeletePeople(personIds);
    const deleted = response.items.filter((person) => personIds.includes(person.id));
    setResponse((current) => {
      const lifecycleCounts = deleted.reduce((counts, person) => adjustCount(counts, person.lifecycle_stage, -1), current.lifecycle_counts);
      return {
        ...current,
        items: current.items.filter((person) => !personIds.includes(person.id)),
        total: Math.max(0, current.total - deleted.length),
        lifecycle_counts: lifecycleCounts,
      };
    });
    // Refetch so the following page backfills the gap, staying put unless this page no longer exists.
    setPage((current) => Math.min(current, lastPageFor(Math.max(0, response.total - deleted.length), pageSize)));
    refresh();
  }

  function replace(person: PersonRecord) {
    setResponse((current) => ({ ...current, items: current.items.map((item) => (item.id === person.id ? person : item)) }));
  }

  /**
   * A stage change moves the person between tabs and changes the tab counts, which only the server
   * can recompute, so show the new record at once and then refetch.
   */
  function applyStageChange(person: PersonRecord) {
    replace(person);
    refresh();
  }

  return { ...response, page, error, setPage, save, add, remove, replace, applyStageChange, refresh };
}
