import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ReactivateCompanyDialog from "@/components/reactivate-company-dialog";
import { bulkReactivateOperatingCompanies, reactivateOperatingCompany } from "@/features/operating-companies/api";

vi.mock("@/features/operating-companies/api", () => ({ reactivateOperatingCompany: vi.fn(), bulkReactivateOperatingCompanies: vi.fn() }));

function renderDialog(companyIds = ["c1"]) {
  const onClose = vi.fn();
  const onReactivated = vi.fn();
  render(<ReactivateCompanyDialog companyIds={companyIds} companyName="Summit Co" actorId="t1" onClose={onClose} onReactivated={onReactivated} />);
  return { onClose, onReactivated, user: userEvent.setup() };
}

describe("ReactivateCompanyDialog", () => {
  beforeEach(() => {
    vi.mocked(reactivateOperatingCompany).mockReset();
    vi.mocked(bulkReactivateOperatingCompanies).mockReset();
  });

  it("restores the roles the exit ended unless told not to", async () => {
    vi.mocked(reactivateOperatingCompany).mockResolvedValue({} as never);
    const { user, onClose, onReactivated } = renderDialog();

    expect(screen.getByRole("heading", { name: "Reactivate Summit Co?" })).toBeInTheDocument();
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

  it("reactivates a whole selection in one request, naming how many", async () => {
    vi.mocked(bulkReactivateOperatingCompanies).mockResolvedValue(3);
    const { user, onClose, onReactivated } = renderDialog(["c1", "c2", "c3"]);

    expect(screen.getByText("Reactivate 3 companies?")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(bulkReactivateOperatingCompanies).toHaveBeenCalledWith(["c1", "c2", "c3"], false, "t1");
    expect(reactivateOperatingCompany).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("shows which company stopped a bulk reactivation and stays open", async () => {
    vi.mocked(bulkReactivateOperatingCompanies).mockRejectedValue(new Error("Live Co has not exited."));
    const { user, onReactivated } = renderDialog(["c1", "c2"]);

    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    expect(await screen.findByText("Live Co has not exited.")).toBeInTheDocument();
    expect(onReactivated).not.toHaveBeenCalled();
  });
});
