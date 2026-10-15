import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CompanyFilterMenu } from "@/components/company-filter-menu";
import { NO_COMPANY_FILTERS } from "@/components/crm-workspace-model";

function renderMenu(overrides: Partial<Parameters<typeof CompanyFilterMenu>[0]> = {}) {
  const props = {
    filters: NO_COMPANY_FILTERS,
    activeCount: 0,
    fundOptions: [["f1", "Summit"]] as (readonly [string, string])[],
    sectorOptions: ["Media"],
    investorOptions: ["Alpha Capital"],
    open: true,
    onToggle: vi.fn(),
    onDismiss: vi.fn(),
    onChange: vi.fn(),
    ...overrides,
  };
  render(<CompanyFilterMenu {...props} />);
  return { props, user: userEvent.setup() };
}

describe("CompanyFilterMenu", () => {
  it("offers the funds, sectors and investors it is given", () => {
    renderMenu();

    expect(screen.getByRole("option", { name: "Summit" })).toHaveValue("f1");
    expect(screen.getByRole("option", { name: "Media" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Alpha Capital" })).toBeInTheDocument();
  });

  it("reports only the filter that changed", async () => {
    const { props, user } = renderMenu();

    await user.selectOptions(screen.getByLabelText("Filter by search fund"), "f1");
    expect(props.onChange).toHaveBeenLastCalledWith({ fund: "f1" });
    await user.selectOptions(screen.getByLabelText("Filter by sector"), "Media");
    expect(props.onChange).toHaveBeenLastCalledWith({ sector: "Media" });
    await user.selectOptions(screen.getByLabelText("Filter by operators"), "without");
    expect(props.onChange).toHaveBeenLastCalledWith({ operators: "without" });
    await user.selectOptions(screen.getByLabelText("Filter by investor"), "none");
    expect(props.onChange).toHaveBeenLastCalledWith({ investor: "none" });
  });

  it("shows how many filters are active and clears them all", async () => {
    const { props, user } = renderMenu({ activeCount: 2, filters: { ...NO_COMPANY_FILTERS, sector: "Media", fund: "f1" } });

    expect(screen.getByRole("button", { name: /Filter\s*2/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(props.onChange).toHaveBeenCalledWith(NO_COMPANY_FILTERS);
  });

  it("disables Clear filters when nothing is filtered", () => {
    renderMenu();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeDisabled();
  });
});
