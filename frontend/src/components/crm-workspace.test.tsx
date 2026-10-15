import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OperatingCompanyRecord } from "@/features/operating-companies/types";

import CrmWorkspace from "./crm-workspace";

function company(name: string, overrides: Partial<OperatingCompanyRecord> = {}): OperatingCompanyRecord {
  return {
    organization_id: `id-${name.toLowerCase().replace(/\s+/g, "-")}`,
    name,
    industry: null,
    industry_detail: null,
    website: null,
    headquarters_display: null,
    status: "active",
    parent_organization_id: null,
    parent_organization_name: null,
    acquired_on: null,
    exited_on: null,
    operators: [],
    investor_count: 0,
    investors: [],
    backed_by_home_firm: false,
    board_member_count: 0,
    board_members: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

type Call = { method: string; path: string; body: unknown };

/** A tiny in-memory stand-in for the API: it lists companies and applies bulk exit, reactivate and delete. */
function fakeApi(initial: OperatingCompanyRecord[], options: { deleteFails?: string } = {}) {
  let companies = initial;
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method !== "GET") calls.push({ method, path: url.pathname, body });

    if (url.pathname === "/api/team-members") return json([]);
    if (url.pathname === "/api/people") return json({ items: [], total: 0, lifecycle_counts: {}, page: 1, page_size: 25, has_next: false });
    if (url.pathname === "/api/search-funds") return json([]);
    if (url.pathname === "/api/operating-companies" && method === "GET") return json(companies);

    const ids: string[] = body?.organization_ids ?? [];
    const update = (changes: Partial<OperatingCompanyRecord>) => {
      companies = companies.map((item) => (ids.includes(item.organization_id) ? { ...item, ...changes } : item));
      return json({ updated_count: ids.length });
    };
    if (url.pathname === "/api/operating-companies/bulk-exit") return update({ status: "exited", exited_on: body.exited_on });
    if (url.pathname === "/api/operating-companies/bulk-reactivate") return update({ status: "active", exited_on: null });
    if (url.pathname === "/api/operating-companies/bulk" && method === "DELETE") {
      if (options.deleteFails) return json({ detail: options.deleteFails }, 409);
      companies = companies.filter((item) => !ids.includes(item.organization_id));
      return json({ deleted_count: ids.length });
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}`);
  };

  vi.stubGlobal("fetch", vi.fn(handler));
  return { calls };
}

async function openCompanies(user: ReturnType<typeof userEvent.setup>) {
  render(<CrmWorkspace />);
  await user.click(screen.getByRole("button", { name: /Operating Companies/ }));
}

const rowFor = (name: string) => screen.getByRole("row", { name: new RegExp(name) });
const tick = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole("checkbox", { name: `Select ${name}` }));

describe("CrmWorkspace operating companies", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks selected companies exited, then reactivates them", async () => {
    const user = userEvent.setup();
    const api = fakeApi([company("Alpha Co"), company("Beta Co"), company("Gamma Co")]);
    await openCompanies(user);
    await screen.findByText("Alpha Co");

    await tick(user, "Alpha Co");
    await tick(user, "Beta Co");
    expect(screen.getByRole("button", { name: "Mark as Exited" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Reactivate" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark as Exited" }));
    const exitModal = screen.getByRole("dialog");
    expect(within(exitModal).getByText("2 selected companies")).toBeInTheDocument();
    await user.click(within(exitModal).getByRole("button", { name: "Mark as Exited" }));

    expect(await screen.findByText("Marked as exited.")).toBeInTheDocument();
    expect(api.calls).toContainEqual(expect.objectContaining({ method: "POST", path: "/api/operating-companies/bulk-exit", body: expect.objectContaining({ organization_ids: ["id-alpha-co", "id-beta-co"] }) }));
    await waitFor(() => expect(within(rowFor("Alpha Co")).getByText("exited")).toBeInTheDocument());
    expect(within(rowFor("Beta Co")).getByText("exited")).toBeInTheDocument();
    expect(within(rowFor("Gamma Co")).getByText("active")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Delete \d/ })).not.toBeInTheDocument();

    await tick(user, "Alpha Co");
    await tick(user, "Beta Co");
    expect(screen.queryByRole("button", { name: "Mark as Exited" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByRole("heading", { name: "Reactivate 2 companies?" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Reactivate" }));

    expect(await screen.findByText("Companies reactivated.")).toBeInTheDocument();
    expect(api.calls).toContainEqual(expect.objectContaining({ path: "/api/operating-companies/bulk-reactivate", body: expect.objectContaining({ organization_ids: ["id-alpha-co", "id-beta-co"], restore_roles: true }) }));
    await waitFor(() => expect(within(rowFor("Alpha Co")).getByText("active")).toBeInTheDocument());
    expect(within(rowFor("Beta Co")).getByText("active")).toBeInTheDocument();
  });

  it("offers neither exit nor reactivate when the selection mixes active and exited companies", async () => {
    const user = userEvent.setup();
    fakeApi([company("Alpha Co", { status: "exited", exited_on: "2026-05-01" }), company("Beta Co")]);
    await openCompanies(user);
    await screen.findByText("Alpha Co");

    await tick(user, "Alpha Co");
    expect(screen.getByRole("button", { name: "Reactivate" })).toBeEnabled();

    await tick(user, "Beta Co");
    expect(screen.queryByRole("button", { name: "Reactivate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as Exited" })).not.toBeInTheDocument();
    const mixed = screen.getByRole("button", { name: "Mark as Exited / Reactivate" });
    expect(mixed).toBeDisabled();
    expect(mixed).toHaveAttribute("title", expect.stringContaining("mixes active and exited"));
    expect(screen.getByRole("button", { name: "Set Sector" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Delete 2" })).toBeEnabled();

    await tick(user, "Alpha Co");
    expect(screen.getByRole("button", { name: "Mark as Exited" })).toBeEnabled();
  });

  it("deletes the selected companies after confirming", async () => {
    const user = userEvent.setup();
    const api = fakeApi([company("Alpha Co"), company("Beta Co")]);
    await openCompanies(user);
    await screen.findByText("Alpha Co");

    await tick(user, "Alpha Co");
    await user.click(screen.getByRole("button", { name: "Delete 1" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Delete 1 operating company? This cannot be undone.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Operating company deleted.")).toBeInTheDocument();
    expect(api.calls).toContainEqual(expect.objectContaining({ method: "DELETE", path: "/api/operating-companies/bulk", body: { organization_ids: ["id-alpha-co"] } }));
    await waitFor(() => expect(screen.queryByText("Alpha Co")).not.toBeInTheDocument());
    expect(screen.getByText("Beta Co")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("keeps the delete dialog open with the reason when the server refuses", async () => {
    const user = userEvent.setup();
    fakeApi([company("Alpha Co")], { deleteFails: "Alpha Co still has operators." });
    await openCompanies(user);
    await screen.findByText("Alpha Co");

    await tick(user, "Alpha Co");
    await user.click(screen.getByRole("button", { name: "Delete 1" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Alpha Co still has operators.")).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha Co" })).toBeChecked();
  });
});
