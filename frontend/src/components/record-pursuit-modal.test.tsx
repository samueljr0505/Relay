import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RecordPursuitModal from "@/components/record-pursuit-modal";
import { createOpportunity } from "@/features/opportunities/api";
import { fetchSearchFunds } from "@/features/search-funds/api";
import { SearchFundRecord } from "@/features/search-funds/types";

vi.mock("@/features/search-funds/api", () => ({ fetchSearchFunds: vi.fn() }));
vi.mock("@/features/opportunities/api", () => ({ createOpportunity: vi.fn() }));

async function renderModal() {
  vi.mocked(fetchSearchFunds).mockResolvedValue([
    { organization_id: "f2", name: "Harbor", phase: "searching" },
    { organization_id: "f1", name: "Alpine", phase: "acquired" },
  ] as SearchFundRecord[]);
  vi.mocked(createOpportunity).mockResolvedValue(undefined as never);
  const onRecorded = vi.fn();
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(<RecordPursuitModal companyId="c1" companyName="ABC Fire" onClose={onClose} onRecorded={onRecorded} />);
  await screen.findByRole("option", { name: "Harbor" });
  return { user, onRecorded, onClose };
}

describe("RecordPursuitModal", () => {
  beforeEach(() => {
    vi.mocked(fetchSearchFunds).mockReset();
    vi.mocked(createOpportunity).mockReset();
  });

  it("requires a search fund before anything is sent", async () => {
    const { user } = await renderModal();

    await user.click(screen.getByRole("button", { name: "Record Pursuit" }));

    expect(screen.getByText("Choose the search fund that pursued this company.")).toBeInTheDocument();
    expect(createOpportunity).not.toHaveBeenCalled();
  });

  it("records the pursuit against the chosen fund, as passed unless changed", async () => {
    const { user, onRecorded, onClose } = await renderModal();

    await user.selectOptions(screen.getByLabelText(/Search Fund/), "f2");
    await user.type(screen.getByLabelText("Notes"), "Priced too high");
    await user.click(screen.getByRole("button", { name: "Record Pursuit" }));

    await waitFor(() => expect(createOpportunity).toHaveBeenCalledTimes(1));
    expect(createOpportunity).toHaveBeenCalledWith(
      "f2",
      expect.objectContaining({ target_company_id: "c1", stage: "passed", notes: "Priced too high" }),
    );
    expect(onRecorded).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("lists funds alphabetically", async () => {
    await renderModal();

    const options = within(screen.getByLabelText(/Search Fund/)).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Select a search fund…", "Alpine", "Harbor"]);
  });
});
