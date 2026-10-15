import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fund, person } from "@/test/fake-api";

import CrmWorkspace from "./crm-workspace";

type User = ReturnType<typeof userEvent.setup>;

const tick = (user: User, name: string) => user.click(screen.getByRole("checkbox", { name: `Select ${name}` }));
const rowFor = (name: string) => screen.getByRole("row", { name: new RegExp(name) });

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CrmWorkspace people", () => {
  async function openPeople(user: User) {
    render(<CrmWorkspace />);
    // With a team on file the app asks who is using it before anything else.
    const prompt = await screen.findByRole("dialog", { name: "Who's using the CRM?" }).catch(() => null);
    if (prompt) await user.click(within(prompt).getAllByRole("button")[0]);
    await screen.findByText("Ann Chen");
  }

  it("adds leads to the selected people and keeps the ones they already have", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann", { leads: ["Sarah Jenkins"] }), person("Bo"), person("Cy")], teamMembers: ["Alex Vance", "Sarah Jenkins"] });
    await openPeople(user);

    await tick(user, "Ann Chen");
    await tick(user, "Bo Chen");
    await user.click(screen.getByRole("button", { name: "Add Lead(s)" }));

    const modal = screen.getByRole("dialog", { name: "Add Lead(s)" });
    expect(within(modal).getByText("2 selected people")).toBeInTheDocument();
    await user.click(within(modal).getByRole("button", { name: "Add" }));
    expect(within(modal).getByText("Choose at least one lead to add.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);

    await user.click(within(modal).getByRole("button", { name: "+ Add lead" }));
    await user.click(await screen.findByRole("button", { name: /Alex Vance/ }));
    await user.click(within(modal).getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Leads added to 2 people.")).toBeInTheDocument();
    expect(api.calls).toEqual([{ method: "PATCH", path: "/api/people/bulk", body: { person_ids: ["id-ann", "id-bo"], add_leads: ["Alex Vance"] } }]);
    await waitFor(() => expect(within(rowFor("Bo Chen")).getByText("Alex Vance")).toBeInTheDocument());
    expect(within(rowFor("Ann Chen")).getByText("Alex Vance, Sarah Jenkins")).toBeInTheDocument();
    expect(within(rowFor("Cy Chen")).queryByText("Alex Vance")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Lead(s)" })).not.toBeInTheDocument();
  });

  it("keeps the lead dialog open with the reason when the server refuses", async () => {
    const user = userEvent.setup();
    fakeApi({ people: [person("Ann")], teamMembers: ["Alex Vance"] }, { addLeads: "Unknown lead: Alex Vance" });
    await openPeople(user);

    await tick(user, "Ann Chen");
    await user.click(screen.getByRole("button", { name: "Add Lead(s)" }));
    const modal = screen.getByRole("dialog", { name: "Add Lead(s)" });
    await user.click(within(modal).getByRole("button", { name: "+ Add lead" }));
    await user.click(await screen.findByRole("button", { name: /Alex Vance/ }));
    await user.click(within(modal).getByRole("button", { name: "Add" }));

    expect(await within(modal).findByText("Unknown lead: Alex Vance")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add Lead(s)" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Ann Chen" })).toBeChecked();
  });

  it("sets one lead source on the selected people, and clears it when left blank", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann", { lead_source: "Referral" }), person("Bo"), person("Cy", { lead_source: "Conference" })] });
    await openPeople(user);
    // Lead Source is a column of the Prospects tab, not of All.
    await user.click(screen.getByRole("button", { name: /^Prospects/ }));
    await screen.findByRole("columnheader", { name: /Lead Source/ });

    await tick(user, "Ann Chen");
    await tick(user, "Bo Chen");
    await user.click(screen.getByRole("button", { name: "Set Lead Source" }));
    const modal = screen.getByRole("dialog", { name: "Set Lead Source" });
    expect(within(modal).getByText("2 selected people")).toBeInTheDocument();
    await user.type(within(modal).getByLabelText("Lead Source"), "  LinkedIn ");
    await user.click(within(modal).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Lead source updated on 2 people.")).toBeInTheDocument();
    expect(api.calls).toEqual([{ method: "PATCH", path: "/api/people/bulk/lead-source", body: { person_ids: ["id-ann", "id-bo"], lead_source: "LinkedIn" } }]);
    await waitFor(() => expect(within(rowFor("Bo Chen")).getByText("LinkedIn")).toBeInTheDocument());
    expect(within(rowFor("Ann Chen")).getByText("LinkedIn")).toBeInTheDocument();
    expect(within(rowFor("Cy Chen")).getByText("Conference")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await tick(user, "Cy Chen");
    await user.click(screen.getByRole("button", { name: "Set Lead Source" }));
    await user.click(within(screen.getByRole("dialog", { name: "Set Lead Source" })).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Lead source updated on 1 person.")).toBeInTheDocument();
    expect(api.calls.at(-1)).toEqual({ method: "PATCH", path: "/api/people/bulk/lead-source", body: { person_ids: ["id-cy"], lead_source: null } });
    await waitFor(() => expect(within(rowFor("Cy Chen")).queryByText("Conference")).not.toBeInTheDocument());
  });

  it("deletes the selected people after confirming", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann"), person("Bo"), person("Cy")] });
    await openPeople(user);

    await tick(user, "Ann Chen");
    await tick(user, "Bo Chen");
    await user.click(screen.getByRole("button", { name: "Delete 2" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Delete 2 people? This cannot be undone.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("People deleted.")).toBeInTheDocument();
    expect(api.calls).toContainEqual(expect.objectContaining({ method: "DELETE", path: "/api/people/bulk", body: { person_ids: ["id-ann", "id-bo"] } }));
    await waitFor(() => expect(screen.queryByText("Ann Chen")).not.toBeInTheDocument());
    expect(screen.queryByText("Bo Chen")).not.toBeInTheDocument();
    expect(screen.getByText("Cy Chen")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("keeps the delete dialog open with the reason when the server refuses", async () => {
    const user = userEvent.setup();
    fakeApi({ people: [person("Ann"), person("Bo")] }, { people: "Ann Chen is a searcher." });
    await openPeople(user);

    await tick(user, "Ann Chen");
    await tick(user, "Bo Chen");
    await user.click(screen.getByRole("button", { name: "Delete 2" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Ann Chen is a searcher.")).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Ann Chen" })).toBeChecked();
  });
});

describe("CrmWorkspace search funds", () => {
  async function openFunds(user: User) {
    render(<CrmWorkspace />);
    await user.click(screen.getByRole("button", { name: /Search Funds/ }));
    await screen.findByText("Alpha Search");
  }

  it("offers only delete for selected funds, and deletes them after confirming", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ funds: [fund("Alpha Search"), fund("Beta Search"), fund("Gamma Search")] });
    await openFunds(user);

    await tick(user, "Alpha Search");
    await tick(user, "Beta Search");
    expect(screen.queryByRole("button", { name: "Add Lead(s)" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete 2" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Delete 2 search funds? Their operating companies are kept but unlinked. This cannot be undone.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Search funds deleted.")).toBeInTheDocument();
    expect(api.calls).toContainEqual(expect.objectContaining({ method: "DELETE", path: "/api/search-funds/bulk", body: { organization_ids: ["id-alpha-search", "id-beta-search"] } }));
    await waitFor(() => expect(screen.queryByText("Alpha Search")).not.toBeInTheDocument());
    expect(screen.queryByText("Beta Search")).not.toBeInTheDocument();
    expect(screen.getByText("Gamma Search")).toBeInTheDocument();
  });

  it("keeps the delete dialog open with the reason when the server refuses", async () => {
    const user = userEvent.setup();
    fakeApi({ funds: [fund("Alpha Search")] }, { funds: "Alpha Search still has people linked." });
    await openFunds(user);

    await tick(user, "Alpha Search");
    await user.click(screen.getByRole("button", { name: "Delete 1" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Alpha Search still has people linked.")).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha Search" })).toBeChecked();
  });
});
