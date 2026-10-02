"use client";

import { useCallback, useEffect, useState } from "react";

import { deleteOrganization } from "@/features/organizations/api";
import { fetchOperatingCompanies } from "./api";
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

  async function remove(organizationIds: string[]) {
    await Promise.all(organizationIds.map((id) => deleteOrganization(id)));
    setItems((current) => current.filter((company) => !organizationIds.includes(company.organization_id)));
    refresh();
  }

  return { items, loaded, error, remove, refresh };
}
