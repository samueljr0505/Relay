import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EditExitDateModal from "@/components/edit-exit-date-modal";
import { updateExitDate } from "@/features/operating-companies/api";

vi.mock("@/features/operating-companies/api", () => ({ updateExitDate: vi.fn() }));

function renderModal(currentDate: string | null) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<EditExitDateModal companyId="id1" companyName="Summit Co" currentDate={currentDate} onClose={onClose} onSaved={onSaved} />);
  return { onSaved, onClose, user: userEvent.setup() };
}

describe("EditExitDateModal", () => {
  beforeEach(() => {
    vi.mocked(updateExitDate).mockReset();
  });

  it("offers to set the date when none is on file", () => {
    renderModal(null);

    expect(screen.getByText("Set Exit Date")).toBeInTheDocument();
    expect(screen.getByLabelText("Exited On")).toHaveValue("");
  });

  it("saves the entered date and closes", async () => {
    vi.mocked(updateExitDate).mockResolvedValue({} as never);
    const { user, onSaved, onClose } = renderModal("2026-03-01");

    await user.clear(screen.getByLabelText("Exited On"));
    await user.type(screen.getByLabelText("Exited On"), "2026-02-10");
    await user.click(screen.getByRole("button", { name: "Save date" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(updateExitDate).toHaveBeenCalledWith("id1", "2026-02-10");
    expect(onClose).toHaveBeenCalled();
  });

  it("will not save an empty date", async () => {
    const { user, onSaved } = renderModal(null);

    await user.click(screen.getByRole("button", { name: "Save date" }));

    expect(await screen.findByText("Enter the date the company exited.")).toBeInTheDocument();
    expect(updateExitDate).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("shows the server's reason and keeps the modal open when saving fails", async () => {
    vi.mocked(updateExitDate).mockRejectedValue(new Error("The exit date is before the company was acquired."));
    const { user, onClose } = renderModal("2026-03-01");

    await user.click(screen.getByRole("button", { name: "Save date" }));

    expect(await screen.findByText("The exit date is before the company was acquired.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
