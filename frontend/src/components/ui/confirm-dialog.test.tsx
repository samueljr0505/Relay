import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "./confirm-dialog";

describe("ConfirmDialog", () => {
  it("is red by default, since most confirmations are destructive", () => {
    render(<ConfirmDialog onCancel={vi.fn()} onConfirm={vi.fn()}>Delete Jane Doe?</ConfirmDialog>);

    expect(screen.getByRole("button", { name: "Delete" })).toHaveClass("danger-action");
  });

  it("uses the dark button for actions that restore something", () => {
    render(<ConfirmDialog confirmLabel="Reactivate" confirmTone="neutral" onCancel={vi.fn()} onConfirm={vi.fn()}>Back to Active.</ConfirmDialog>);

    const confirm = screen.getByRole("button", { name: "Reactivate" });
    expect(confirm).toHaveClass("dark-action");
    expect(confirm).not.toHaveClass("danger-action");
  });

  it("reports confirm and cancel", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmDialog onCancel={onCancel} onConfirm={onConfirm}>Sure?</ConfirmDialog>);

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
