import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WorkspaceSidebar } from "@/components/workspace-sidebar";

const items = [
  { view: "people" as const, label: "People", icon: "people" as const },
  { view: "funds" as const, label: "Search Funds", icon: "funds" as const },
];

function renderSidebar(collapsed = false) {
  const onSelect = vi.fn();
  const onToggleCollapsed = vi.fn();
  render(<WorkspaceSidebar items={items} view="people" collapsed={collapsed} workspaceName="Endurance" member={null} onToggleCollapsed={onToggleCollapsed} onSelect={onSelect} />);
  return { onSelect, onToggleCollapsed, user: userEvent.setup() };
}

describe("WorkspaceSidebar", () => {
  it("selects the view that was clicked", async () => {
    const { onSelect, user } = renderSidebar();

    await user.click(screen.getByRole("button", { name: /Search Funds/ }));
    expect(onSelect).toHaveBeenCalledWith("funds");
  });

  it("offers to collapse or expand depending on its state", async () => {
    const open = renderSidebar();
    await open.user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(open.onToggleCollapsed).toHaveBeenCalled();
  });

  it("labels the toggle Expand when collapsed and titles the links", () => {
    renderSidebar(true);

    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /People/ })).toHaveAttribute("title", "People");
  });
});
