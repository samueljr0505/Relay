import { Dispatch, SetStateAction, useEffect, useState } from "react";

import { OperatingCompanyRecord } from "@/features/operating-companies/types";
import { fetchPerson } from "@/features/people/api";
import { PersonRecord } from "@/features/people/types";

import { View } from "./crm-workspace-model";

/**
 * Which person, search fund or operating company has its detail page open, kept in step with the
 * address bar (?person=, ?fund=, ?company=) so a copied link reopens the same record.
 */
export function useOpenRecords({ setView, peopleRecords, companiesLoaded, companyRecords }: {
  setView: Dispatch<SetStateAction<View>>;
  peopleRecords: PersonRecord[];
  companiesLoaded: boolean;
  companyRecords: OperatingCompanyRecord[];
}) {
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [openPersonFallback, setOpenPersonFallback] = useState<PersonRecord | null>(null);
  const [openFundId, setOpenFundId] = useState<string | null>(null);
  const [openCompanyId, setOpenCompanyId] = useState<string | null>(null);

  // Restore a deep link on first load, e.g. from a copied link. This has to run after mount (the
  // URL isn't known during server rendering), so it syncs from `window` once rather than
  // computing state during render.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const personId = params.get("person");
    const fundId = params.get("fund");
    const companyId = params.get("company");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the initial browser URL, not a derived-state loop
    if (personId) setOpenPersonId(personId);
    if (fundId) { setOpenFundId(fundId); setView("funds"); }
    if (companyId) { setOpenCompanyId(companyId); setView("companies"); }
  }, [setView]);

  // A link to a company that no longer exists (deleted, or a mistyped id) would otherwise leave an
  // open-but-empty state behind the list and keep the dead id in the address bar.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears a stale id once the list has loaded and doesn't contain it
    if (companiesLoaded && openCompanyId && !companyRecords.some((company) => company.organization_id === openCompanyId)) setOpenCompanyId(null);
  }, [companiesLoaded, openCompanyId, companyRecords]);

  // The open person may not be on the currently loaded page of results (always true for a fresh
  // deep link, since the list starts empty): fetch it directly so the detail page still resolves.
  useEffect(() => {
    if (!openPersonId || peopleRecords?.some((person) => person.id === openPersonId)) return;
    if (openPersonFallback?.id === openPersonId) return;
    let cancelled = false;
    fetchPerson(openPersonId)
      .then((person) => { if (!cancelled) setOpenPersonFallback(person); })
      .catch(() => { if (!cancelled) setOpenPersonId(null); });
    return () => { cancelled = true; };
  }, [openPersonId, peopleRecords, openPersonFallback]);

  // Keep the URL in sync so the address bar (and a "Copy Link") always points back to what's open.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (openPersonId) params.set("person", openPersonId);
    else params.delete("person");
    if (openFundId) params.set("fund", openFundId);
    else params.delete("fund");
    if (openCompanyId) params.set("company", openCompanyId);
    else params.delete("company");
    const query = params.toString();
    window.history.replaceState(null, "", query ? `${window.location.pathname}?${query}` : window.location.pathname);
  }, [openPersonId, openFundId, openCompanyId]);

  function closeAll() {
    setOpenPersonId(null);
    setOpenFundId(null);
    setOpenCompanyId(null);
  }

  return { openPersonId, setOpenPersonId, openPersonFallback, openFundId, setOpenFundId, openCompanyId, setOpenCompanyId, closeAll };
}
