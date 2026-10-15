import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ReactivateCompanyDialog from "@/components/reactivate-company-dialog";
import { reactivateOperatingCompany } from "@/features/operating-companies/api";

vi.mock("@/features/operating-companies/api", () => ({ reactivateOperatingCompany: vi.fn() }));

function renderDialog() {
  const onClose = vi.fn();
  const onReactivated = vi.fn();
  render(<ReactivateCompanyDialog companyId="c1" companyName="Summit Co" actorId="t1" onClose={onClose} onReactivated={onReactivated} />);
  return { onClose, onReactivated, user: userEvent.setup() };
}

describe("ReactivateCompanyDialog", () => {
  beforeEach(() => {
    vi.mocked(reactivateOperatingCompany).mockReset();
  });

  it("restores the roles the exit ended unless told not to", async () => {
    vi.mocked(reactivateOperatingCompany).mockResolvedValue({} as never);
    const { user, onClose, onReactivated } = renderDialog();

    expect(screen.getByRole("checkbox")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(reactivateOperatingCompany).toHaveBeenCalledWith("c1", true, "t1");
    expect(onClose).toHaveBeenCalled();
  });

  it("reactivates without restoring when the box is cleared", async () => {
    vi.mocked(reactivateOperatingCompany).mockResolvedValue({} as never);
    const { user } = renderDialog();

    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    await waitFor(() => expect(reactivateOperatingCompany).toHaveBeenCalledWith("c1", false, "t1"));
  });

  it("shows the server's reason and stays open when reactivating fails", async () => {
    vi.mocked(reactivateOperatingCompany).mockRejectedValue(new Error("Summit Co has not exited."));
    const { user, onClose, onReactivated } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    expect(await screen.findByText("Summit Co has not exited.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onReactivated).not.toHaveBeenCalled();
  });

  it("closes without changing anything on cancel", async () => {
    const { user, onClose } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onClose).toHaveBeenCalled();
    expect(reactivateOperatingCompany).not.toHaveBeenCalled();
  });
});
