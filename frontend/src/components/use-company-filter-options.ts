import { useMemo } from "react";

import { OperatingCompanyRecord } from "@/features/operating-companies/types";

import { CompanyFilters } from "./crm-workspace-model";

const byText = (a: string, b: string) => a.localeCompare(b);

/** The choices the company filter menu offers, and the ids of the companies passing the chosen filters. */
export function useCompanyFilterOptions(companies: OperatingCompanyRecord[], filters: CompanyFilters) {
  const fundOptions = useMemo(
    () => Array.from(new Map(companies.flatMap((company) => company.parent_organization_id && company.parent_organization_name ? [[company.parent_organization_id, company.parent_organization_name] as const] : [])).entries()).sort((a, b) => byText(a[1], b[1])),
    [companies],
  );
  const sectorOptions = useMemo(
    () => Array.from(new Set(companies.flatMap((company) => company.industry ? [company.industry] : []))).sort(byText),
    [companies],
  );
  const investorOptions = useMemo(
    () => Array.from(new Set(companies.flatMap((company) => company.investors))).sort(byText),
    [companies],
  );
  const matchingIds = useMemo(() => new Set(companies.filter((company) => {
    if (filters.fund === "none" ? company.parent_organization_id : filters.fund && company.parent_organization_id !== filters.fund) return false;
    if (filters.sector && company.industry !== filters.sector) return false;
    if (filters.operators === "with" && company.operators.length === 0) return false;
    if (filters.operators === "without" && company.operators.length > 0) return false;
    if (filters.investor === "none" ? company.investors.length > 0 : filters.investor === "any" ? company.investors.length === 0 : filters.investor && !company.investors.includes(filters.investor)) return false;
    return true;
  }).map((company) => company.organization_id)), [companies, filters]);
  const activeCount = Object.values(filters).filter(Boolean).length;

  return { fundOptions, sectorOptions, investorOptions, matchingIds, activeCount };
}
