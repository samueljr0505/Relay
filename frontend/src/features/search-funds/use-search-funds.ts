"use client";

import { useCallback, useEffect, useState } from "react";

import { bulkDeleteSearchFunds, closeSearchFund, fetchSearchFunds, saveSearchFund } from "./api";
import { SearchFundFormValues, SearchFundRecord } from "./types";

export function useSearchFunds() {
  const [items, setItems] = useState<SearchFundRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchSearchFunds(controller.signal)
      .then((next) => {
        setItems(next);
        setError("");
        setLoaded(true);
      })
      .catch((reason: unknown) => {
        if (reason instanceof Error && reason.name !== "AbortError") setError(reason.message);
      });
    return () => controller.abort();
  }, [refreshToken]);

  const refresh = useCallback(() => setRefreshToken((token) => token + 1), []);

  /** Saves, then reloads the list so the fund's searchers and operating company stay accurate. */
  async function save(values: SearchFundFormValues, organizationId?: string) {
    const saved = await saveSearchFund(values, organizationId);
    refresh();
    return saved;
  }

  /** Throws with the server's reason when a fund is still linked to people or other records. */
  async function remove(organizationIds: string[]) {
    await bulkDeleteSearchFunds(organizationIds);
    setItems((current) => current.filter((fund) => !organizationIds.includes(fund.organization_id)));
    refresh();
  }

  /** Marks a search as ended without an acquisition. */
  async function closeSearch(organizationId: string) {
    const closed = await closeSearchFund(organizationId);
    refresh();
    return closed;
  }

  return { items, loaded, error, save, remove, closeSearch, refresh };
}
