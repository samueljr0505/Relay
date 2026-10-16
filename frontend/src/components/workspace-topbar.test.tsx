import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { signOutAction } from "@/app/actions";
import { WorkspaceTopbar } from "@/components/workspace-topbar";
import { SignedInMember } from "@/features/workspace/api";

const member: SignedInMember = {
  name: "Alex Vance",
  email: "alex@endurance.test",
  team_member_id: "tm-alex",
  team_member_name: "Alex Vance",
  is_admin: true,
};

describe("WorkspaceTopbar", () => {
  it("shows who is signed in and signs them out", async () => {
    const user = userEvent.setup();
    render(<WorkspaceTopbar workspaceName="Endurance" member={member} />);

    await user.click(screen.getByRole("button", { name: /Signed in as Alex Vance/ }));
    expect(screen.getByText("alex@endurance.test")).toBeInTheDocument();
    expect(screen.getByText("Endurance · Admin")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOutAction).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Signing out…" })).toBeDisabled();
  });

  it("has no one to name before the account loads", () => {
    render(<WorkspaceTopbar workspaceName={null} member={null} />);

    expect(screen.getByRole("button", { name: /Account/ })).toHaveTextContent("?");
  });
});
