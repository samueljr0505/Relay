import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EditConclusionDateModal from "@/components/edit-conclusion-date-modal";
import { updateConclusionDate } from "@/features/search-funds/api";

vi.mock("@/features/search-funds/api", () => ({ updateConclusionDate: vi.fn() }));

function renderModal(currentDate: string | null) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<EditConclusionDateModal fundId="id1" fundName="Summit Fund" currentDate={currentDate} onClose={onClose} onSaved={onSaved} />);
  return { onSaved, onClose, user: userEvent.setup() };
}

describe("EditConclusionDateModal", () => {
  beforeEach(() => {
    vi.mocked(updateConclusionDate).mockReset();
  });

  it("offers to set the date when none is on file", () => {
    renderModal(null);

    expect(screen.getByText("Set Search End Date")).toBeInTheDocument();
    expect(screen.getByLabelText("Search Ended On")).toHaveValue("");
  });

  it("saves the entered date and closes", async () => {
    vi.mocked(updateConclusionDate).mockResolvedValue({} as never);
    const { user, onSaved, onClose } = renderModal("2026-03-01");

    await user.clear(screen.getByLabelText("Search Ended On"));
    await user.type(screen.getByLabelText("Search Ended On"), "2026-02-10");
    await user.click(screen.getByRole("button", { name: "Save date" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(updateConclusionDate).toHaveBeenCalledWith("id1", "2026-02-10");
    expect(onClose).toHaveBeenCalled();
  });

  it("will not save an empty date", async () => {
    const { user, onSaved } = renderModal(null);

    await user.click(screen.getByRole("button", { name: "Save date" }));

    expect(await screen.findByText("Enter the date the search ended.")).toBeInTheDocument();
    expect(updateConclusionDate).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("shows the server's reason and keeps the modal open when saving fails", async () => {
    vi.mocked(updateConclusionDate).mockRejectedValue(new Error("The conclusion date is before the search began."));
    const { user, onClose } = renderModal("2026-03-01");

    await user.click(screen.getByRole("button", { name: "Save date" }));

    expect(await screen.findByText("The conclusion date is before the search began.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
