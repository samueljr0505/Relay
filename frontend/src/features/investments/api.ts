import { InvestmentFormValues, InvestmentRecord } from "./types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** FastAPI returns a string `detail` for domain errors and an array of field errors for validation failures. */
async function errorMessage(response: Response, fallback: string): Promise<string> {
  const detail = (await response.json().catch(() => null))?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string") return detail[0].msg;
  return fallback;
}

async function request(input: string, init: RequestInit | undefined, fallback: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch {
    throw new Error(`Could not reach the CRM API at ${apiUrl}. Make sure the backend is running.`);
  }
  if (!response.ok) throw new Error(await errorMessage(response, fallback));
  return response;
}

export async function fetchInvestments(recipientOrganizationId: string, signal?: AbortSignal): Promise<InvestmentRecord[]> {
  const response = await request(
    `${apiUrl}/api/organizations/${recipientOrganizationId}/investments`,
    { signal },
    "Could not load investors.",
  );
  return response.json();
}

export async function createInvestment(recipientOrganizationId: string, values: InvestmentFormValues): Promise<InvestmentRecord> {
  const response = await request(
    `${apiUrl}/api/organizations/${recipientOrganizationId}/investments`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not record this investment.",
  );
  return response.json();
}

export async function updateInvestment(investmentId: string, values: Partial<InvestmentFormValues>): Promise<InvestmentRecord> {
  const response = await request(
    `${apiUrl}/api/investments/${investmentId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
    "Could not update this investment.",
  );
  return response.json();
}

export async function deleteInvestment(investmentId: string): Promise<void> {
  await request(`${apiUrl}/api/investments/${investmentId}`, { method: "DELETE" }, "Could not delete this investment.");
}
