"use client";

import { useCallback, useEffect, useState } from "react";

import { bulkDeleteOperatingCompanies, fetchOperatingCompanies } from "./api";
import { OperatingCompanyRecord } from "./types";

export function useOperatingCompanies() {
  const [items, setItems] = useState<OperatingCompanyRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchOperatingCompanies(controller.signal)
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

  /** Throws with the server's reason when any company is still linked to people or other records. */
  async function remove(organizationIds: string[]) {
    await bulkDeleteOperatingCompanies(organizationIds);
    setItems((current) => current.filter((company) => !organizationIds.includes(company.organization_id)));
    refresh();
  }

  return { items, loaded, error, remove, refresh };
}
