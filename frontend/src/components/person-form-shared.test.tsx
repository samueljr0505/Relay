import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LeadsPicker } from "@/components/person-form-shared";
import { TeamMember } from "@/features/people/types";

const member = (id: string, name: string): TeamMember => ({ id, name, email: null, is_active: true });

describe("LeadsPicker", () => {
  it("offers only the team members it is given", async () => {
    const user = userEvent.setup();
    render(<LeadsPicker id="leads" teamMembers={[member("1", "Priya Rao"), member("2", "Dan Lee")]} loaded selected={[]} onToggle={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Add lead/ }));

    expect(screen.getByRole("button", { name: /Priya Rao/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Dan Lee/ })).toBeInTheDocument();
    expect(screen.queryByText("Alex Vance")).not.toBeInTheDocument();
  });

  it("leaves out people who are already leads and reports a pick", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(<LeadsPicker id="leads" teamMembers={[member("1", "Priya Rao"), member("2", "Dan Lee")]} loaded selected={["Priya Rao"]} onToggle={onToggle} />);

    await user.click(screen.getByRole("button", { name: /Add lead/ }));

    expect(screen.getAllByText("Priya Rao")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /Dan Lee/ }));
    expect(onToggle).toHaveBeenCalledWith("Dan Lee");
  });

  it("says so when the workspace has no team yet", async () => {
    const user = userEvent.setup();
    render(<LeadsPicker id="leads" teamMembers={[]} loaded selected={[]} onToggle={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Add lead/ }));

    expect(screen.getByText("No team members yet.")).toBeInTheDocument();
  });
});
