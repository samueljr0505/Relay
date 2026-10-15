import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { company, fakeApi } from "@/test/fake-api";

import CrmWorkspace from "./crm-workspace";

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
    const api = fakeApi({ companies: [company("Alpha Co"), company("Beta Co"), company("Gamma Co")] });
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
    fakeApi({ companies: [company("Alpha Co", { status: "exited", exited_on: "2026-05-01" }), company("Beta Co")] });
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
    const api = fakeApi({ companies: [company("Alpha Co"), company("Beta Co")] });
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
    fakeApi({ companies: [company("Alpha Co")] }, { companies: "Alpha Co still has operators." });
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
