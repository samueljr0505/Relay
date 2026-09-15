"use client";

import { useEffect, useState } from "react";

import { fetchPeople, savePerson } from "./api";
import { PeopleResponse, PersonFormValues, PersonRecord } from "./types";

export const PEOPLE_PAGE_SIZE = 25;

export function usePeople(query: string, lifecycleStage: string) {
  const [response, setResponse] = useState<PeopleResponse>({ items: [], total: 0, lifecycle_counts: {}, page: 1, page_size: PEOPLE_PAGE_SIZE, has_next: false });
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchPeople(page, PEOPLE_PAGE_SIZE, query, lifecycleStage, controller.signal)
      .then(setResponse)
      .catch((reason: unknown) => {
        if (reason instanceof Error && reason.name !== "AbortError") setError(reason.message);
      });
    return () => controller.abort();
  }, [lifecycleStage, page, query]);

  async function save(values: PersonFormValues, personId?: string) {
    const saved = await savePerson(values, personId);
    setPage(1);
    return saved;
  }

  function replace(person: PersonRecord) {
    setResponse((current) => ({ ...current, items: current.items.map((item) => item.id === person.id ? person : item) }));
  }

  return { ...response, page, error, setPage, save, replace };
}
