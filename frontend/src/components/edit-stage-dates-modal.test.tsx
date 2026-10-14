import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EditStageDatesModal from "@/components/edit-stage-dates-modal";
import { updateLifecyclePeriodDates } from "@/features/people/api";
import { LifecyclePeriod, PersonRecord } from "@/features/people/types";

vi.mock("@/features/people/api", () => ({ updateLifecyclePeriodDates: vi.fn() }));

function period(overrides: Partial<LifecyclePeriod>): LifecyclePeriod {
  return {
    id: "per1",
    sequence: 2,
    stage: "searcher",
    organization_name: "Summit Fund",
    started_on: null,
    ended_on: null,
    is_current: false,
    ...overrides,
  } as LifecyclePeriod;
}

function renderModal(p: LifecyclePeriod) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<EditStageDatesModal personId="p1" stageLabel="Searcher" period={p} onClose={onClose} onSaved={onSaved} />);
  return { onSaved, onClose, user: userEvent.setup() };
}

describe("EditStageDatesModal", () => {
  beforeEach(() => {
    vi.mocked(updateLifecyclePeriodDates).mockReset();
  });

  it("sends only the date that changed", async () => {
    const saved = { id: "p1" } as PersonRecord;
    vi.mocked(updateLifecyclePeriodDates).mockResolvedValue(saved);
    const { user, onSaved } = renderModal(period({ ended_on: "2026-05-01" }));

    await user.type(screen.getByLabelText("Started"), "2026-02-01");
    await user.click(screen.getByRole("button", { name: "Save dates" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(updateLifecyclePeriodDates).toHaveBeenCalledWith("p1", "per1", { started_on: "2026-02-01" });
  });

  it("marks a cleared date unknown", async () => {
    vi.mocked(updateLifecyclePeriodDates).mockResolvedValue({} as PersonRecord);
    const { user } = renderModal(period({ started_on: "2026-02-01" }));

    await user.clear(screen.getByLabelText("Started"));
    await user.click(screen.getByRole("button", { name: "Save dates" }));

    await waitFor(() => expect(updateLifecyclePeriodDates).toHaveBeenCalledWith("p1", "per1", { started_on: null }));
  });

  it("does not offer an end date on the current stage", () => {
    renderModal(period({ is_current: true }));

    expect(screen.getByLabelText("Ended")).toBeDisabled();
  });

  it("shows the server's reason and keeps the modal open when saving fails", async () => {
    const { user, onClose } = renderModal(period({ started_on: "2026-02-01" }));
    vi.mocked(updateLifecyclePeriodDates).mockRejectedValue(new Error("The end date is before the start date."));

    await user.clear(screen.getByLabelText("Started"));
    await user.type(screen.getByLabelText("Started"), "2026-03-01");
    await user.click(screen.getByRole("button", { name: "Save dates" }));

    expect(await screen.findByText("The end date is before the start date.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
