import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeApi, person } from "@/test/fake-api";

import CrmWorkspace from "./crm-workspace";

type User = ReturnType<typeof userEvent.setup>;

const rowFor = (name: string) => screen.getByRole("row", { name: new RegExp(name) });

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Opens the app and, when a team is on file, answers the "who is using the CRM" prompt. */
async function openApp(user: User, firstVisible: string) {
  render(<CrmWorkspace />);
  const prompt = await screen.findByRole("dialog", { name: "Who's using the CRM?" }).catch(() => null);
  if (prompt) await user.click(within(prompt).getAllByRole("button")[0]);
  await screen.findByText(firstVisible);
}

async function openRowMenu(user: User, name: string, item: string) {
  await user.click(within(rowFor(name)).getByRole("button", { name: "···" }));
  await user.click(await screen.findByRole("button", { name: item }));
}

describe("adding a person", () => {
  it("asks for the required names, then creates the person and lists them", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann")] });
    await openApp(user, "Ann Chen");

    await user.click(screen.getByRole("button", { name: /Add Person/ }));
    const modal = screen.getByRole("dialog", { name: "Add Person" });
    // The browser's own required-field check would stop this click; the form's check is what we test.
    modal.querySelectorAll("input[required]").forEach((input) => input.removeAttribute("required"));
    await user.click(within(modal).getByRole("button", { name: "Create Person" }));
    expect(within(modal).getByText("First name is required.")).toBeInTheDocument();
    expect(within(modal).getByText("Last name is required.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);

    await user.type(within(modal).getByLabelText(/First Name/), "Dana");
    await user.type(within(modal).getByLabelText(/Last Name/), "Okafor");
    await user.type(within(modal).getByLabelText("Country"), "Nigeria");
    await user.click(within(modal).getByRole("button", { name: "Create Person" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add Person" })).not.toBeInTheDocument());
    expect(api.calls).toEqual([expect.objectContaining({ method: "POST", path: "/api/people", body: expect.objectContaining({ first_name: "Dana", last_name: "Okafor", country: "Nigeria", lifecycle: { stage: "prospect", prospect_score: null } }) })]);
    expect(within(rowFor("Dana Okafor")).getByText("Nigeria")).toBeInTheDocument();
    expect(rowFor("Ann Chen")).toBeInTheDocument();
  });

  it("keeps the form open with the reason when the server refuses", async () => {
    const user = userEvent.setup();
    fakeApi({ people: [person("Ann")] }, { savePerson: "A person with that email already exists." });
    await openApp(user, "Ann Chen");

    await user.click(screen.getByRole("button", { name: /Add Person/ }));
    const modal = screen.getByRole("dialog", { name: "Add Person" });
    await user.type(within(modal).getByLabelText(/First Name/), "Dana");
    await user.type(within(modal).getByLabelText(/Last Name/), "Okafor");
    await user.click(within(modal).getByRole("button", { name: "Create Person" }));

    expect(await within(modal).findByText("A person with that email already exists.")).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /Dana Okafor/ })).not.toBeInTheDocument();
  });
});

describe("editing a person", () => {
  it("saves the changed details and shows them in the row", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann", { country: "France" }), person("Bo")] });
    await openApp(user, "Ann Chen");

    await openRowMenu(user, "Ann Chen", "Edit");
    const modal = screen.getByRole("dialog", { name: "Edit Person" });
    const country = within(modal).getByLabelText("Country");
    expect(country).toHaveValue("France");
    await user.clear(country);
    await user.type(country, "Spain");
    await user.click(within(modal).getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Person updated.")).toBeInTheDocument();
    expect(api.calls).toEqual([expect.objectContaining({ method: "PATCH", path: "/api/people/id-ann", body: expect.objectContaining({ first_name: "Ann", country: "Spain" }) })]);
    expect(within(rowFor("Ann Chen")).getByText("Spain")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Edit Person" })).not.toBeInTheDocument();
  });

  it("refuses an invalid LinkedIn address without calling the server", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann")] });
    await openApp(user, "Ann Chen");

    await openRowMenu(user, "Ann Chen", "Edit");
    const modal = screen.getByRole("dialog", { name: "Edit Person" });
    await user.type(within(modal).getByLabelText("LinkedIn URL"), "https://example.com/ann");
    await user.click(within(modal).getByRole("button", { name: "Save changes" }));

    expect(within(modal).getByText("Enter a valid LinkedIn URL.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});

describe("changing a person's stage", () => {
  it("needs the search fund, then moves the prospect to searcher", async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      people: [person("Ann"), person("Bo")],
      organizations: [{ id: "org-summit", name: "Summit Search", organization_type: "search_fund" }],
    });
    await openApp(user, "Ann Chen");
    expect(within(rowFor("Ann Chen")).getByText(/^prospect$/i)).toBeInTheDocument();

    await openRowMenu(user, "Ann Chen", "Update Stage");
    const modal = screen.getByRole("dialog", { name: /Ann Chen/ });
    expect(within(modal).getByRole("radio", { name: /Searcher/ })).toBeChecked();
    await user.click(within(modal).getByRole("button", { name: "Change stage" }));
    expect(within(modal).getByText("Select the search fund.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);

    await user.click(within(modal).getByPlaceholderText("Select or search fund…"));
    await user.click(await screen.findByText("Summit Search"));
    await user.click(within(modal).getByRole("button", { name: "Change stage" }));

    expect(await screen.findByText("Stage updated.")).toBeInTheDocument();
    expect(api.calls).toEqual([expect.objectContaining({ method: "POST", path: "/api/people/id-ann/lifecycle/transitions", body: expect.objectContaining({ stage: "searcher", organization_id: "org-summit", prospect_score: null }) })]);
    await waitFor(() => expect(within(rowFor("Ann Chen")).getByText(/^searcher$/i)).toBeInTheDocument());
    expect(within(rowFor("Ann Chen")).getByText("Summit Search")).toBeInTheDocument();
    expect(within(rowFor("Bo Chen")).getByText(/^prospect$/i)).toBeInTheDocument();
  });
});

describe("the filter menu", () => {
  it("hides and restores columns, keeps the name pinned, and remembers the choice", async () => {
    const user = userEvent.setup();
    fakeApi({ people: [person("Ann", { country: "France" })] });
    const { unmount } = render(<CrmWorkspace />);
    await screen.findByText("Ann Chen");
    expect(screen.getByRole("columnheader", { name: /Country/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Filter/ }));
    expect(await screen.findByRole("checkbox", { name: /^Name/ })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Country" }));
    expect(screen.queryByRole("columnheader", { name: /Country/ })).not.toBeInTheDocument();
    expect(within(rowFor("Ann Chen")).queryByText("France")).not.toBeInTheDocument();

    unmount();
    render(<CrmWorkspace />);
    await screen.findByText("Ann Chen");
    expect(screen.queryByRole("columnheader", { name: /Country/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Filter/ }));
    await user.click(await screen.findByRole("checkbox", { name: "Country" }));
    expect(screen.getByRole("columnheader", { name: /Country/ })).toBeInTheDocument();
    expect(within(rowFor("Ann Chen")).getByText("France")).toBeInTheDocument();
  });

  it("asks the server for only the people with unknown stage dates", async () => {
    const user = userEvent.setup();
    const api = fakeApi({ people: [person("Ann")] });
    render(<CrmWorkspace />);
    await screen.findByText("Ann Chen");
    expect(api.peopleListQueries.at(-1)).not.toContain("missing_dates");

    await user.click(screen.getByRole("button", { name: /Filter/ }));
    await user.click(await screen.findByRole("checkbox", { name: "Unknown stage dates" }));

    await waitFor(() => expect(api.peopleListQueries.at(-1)).toContain("missing_dates=true"));
    expect(screen.getByText("Unknown dates")).toBeInTheDocument();
  });
});

describe("opening a record from a link", () => {
  it("opens the person in the address bar, and drops the link when going back", async () => {
    window.history.replaceState(null, "", "/?person=id-ann");
    const user = userEvent.setup();
    fakeApi({ people: [person("Ann"), person("Bo")] });
    render(<CrmWorkspace />);

    expect(await screen.findByRole("heading", { name: "Ann Chen" })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /Bo Chen/ })).not.toBeInTheDocument();
    expect(window.location.search).toBe("?person=id-ann");

    await user.click(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("button", { name: "People" }));
    expect(await screen.findByRole("row", { name: /Bo Chen/ })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("finds a linked person who is not on the loaded page", async () => {
    window.history.replaceState(null, "", "/?person=id-zed");
    fakeApi({ people: [person("Ann")], unlistedPeople: [person("Zed")] });
    render(<CrmWorkspace />);

    expect(await screen.findByRole("heading", { name: "Zed Chen" })).toBeInTheDocument();
  });

  it("forgets a linked person who no longer exists", async () => {
    window.history.replaceState(null, "", "/?person=id-gone");
    fakeApi({ people: [person("Ann")] });
    render(<CrmWorkspace />);

    expect(await screen.findByRole("row", { name: /Ann Chen/ })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("forgets a linked company that no longer exists and shows the companies list", async () => {
    window.history.replaceState(null, "", "/?company=id-gone");
    fakeApi({});
    render(<CrmWorkspace />);

    expect(await screen.findByRole("heading", { name: "Operating Companies" })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(""));
  });
});
