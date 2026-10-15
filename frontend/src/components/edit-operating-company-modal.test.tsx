import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EditOperatingCompanyModal from "@/components/edit-operating-company-modal";
import { fetchSectors } from "@/features/operating-companies/api";
import { OrganizationRecord, updateOrganization } from "@/features/organizations/api";

vi.mock("@/features/operating-companies/api", () => ({ fetchSectors: vi.fn() }));
vi.mock("@/features/organizations/api", () => ({ updateOrganization: vi.fn() }));

function renderModal(status: string) {
  const company = { id: "c1", name: "Summit Co", status } as OrganizationRecord;
  render(<EditOperatingCompanyModal company={company} onClose={vi.fn()} onSaved={vi.fn()} />);
  return userEvent.setup();
}

describe("EditOperatingCompanyModal", () => {
  beforeEach(() => {
    vi.mocked(fetchSectors).mockResolvedValue([]);
    vi.mocked(updateOrganization).mockReset();
    vi.mocked(updateOrganization).mockResolvedValue({} as OrganizationRecord);
  });

  it.each([
    ["active", "Mark as Exited"],
    ["exited", "Reactivate"],
  ])("shows the %s status read-only and points to %s", (status, action) => {
    renderModal(status);

    expect(screen.getByLabelText("Status")).toBeDisabled();
    expect(screen.getByText(new RegExp(action))).toBeInTheDocument();
  });

  it("never sends the status, so an edit cannot exit or reactivate the company", async () => {
    const user = renderModal("exited");

    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(updateOrganization).toHaveBeenCalled());
    expect(vi.mocked(updateOrganization).mock.calls[0][1]).not.toHaveProperty("status");
  });
});
