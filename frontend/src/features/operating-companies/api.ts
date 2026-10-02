import { OperatingCompanyRecord } from "./types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function fetchOperatingCompanies(signal?: AbortSignal): Promise<OperatingCompanyRecord[]> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/operating-companies`, { signal });
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error("Could not load operating companies.");
  return response.json();
}
