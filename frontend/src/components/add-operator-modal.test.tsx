import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AddOperatorModal from "@/components/add-operator-modal";
import { addOperator } from "@/features/operating-companies/api";
import { fetchPeople } from "@/features/people/api";
import { PeopleResponse, PersonRecord } from "@/features/people/types";

vi.mock("@/features/people/api", () => ({ fetchPeople: vi.fn() }));
vi.mock("@/features/operating-companies/api", () => ({ addOperator: vi.fn() }));

function person(overrides: Partial<PersonRecord>): PersonRecord {
  return {
    id: "p1",
    first_name: "Pat",
    last_name: "Prospect",
    lifecycle_stage: "prospect",
    lifecycle: [],
    ...overrides,
  } as PersonRecord;
}

const searcher = person({
  id: "s1",
  first_name: "Sam",
  last_name: "Searcher",
  lifecycle_stage: "searcher",
  lifecycle: [{ is_current: true, stage: "searcher", organization_name: "Summit Fund" } as PersonRecord["lifecycle"][number]],
});

async function renderAndSearch(results: PersonRecord[], overrides: { currentOperatorIds?: string[] } = {}) {
  vi.mocked(fetchPeople).mockResolvedValue({ items: results } as PeopleResponse);
  vi.mocked(addOperator).mockResolvedValue(undefined as never);
  const onAdded = vi.fn();
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <AddOperatorModal
      companyId="c1"
      companyName="ABC Fire"
      currentOperatorIds={overrides.currentOperatorIds ?? []}
      onClose={onClose}
      onAdded={onAdded}
    />,
  );
  await user.type(screen.getByLabelText("Person"), "sam");
  await screen.findByText(`${results[0].first_name} ${results[0].last_name}`);
  return { user, onAdded, onClose };
}

describe("AddOperatorModal", () => {
  beforeEach(() => {
    vi.mocked(fetchPeople).mockReset();
    vi.mocked(addOperator).mockReset();
  });

  it("adds a non-searcher straight away, without recording an acquisition", async () => {
    const { user, onAdded, onClose } = await renderAndSearch([person({})]);

    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(addOperator).toHaveBeenCalledTimes(1));
    expect(addOperator).toHaveBeenCalledWith("c1", expect.objectContaining({ person_id: "p1", record_acquisition: false }));
    expect(onAdded).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("asks before recording an acquisition for a searcher, and sends nothing until confirmed", async () => {
    const { user, onAdded } = await renderAndSearch([searcher]);

    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByText(/also records Summit Fund.s\s+acquisition of ABC Fire/)).toBeInTheDocument();
    expect(addOperator).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Record acquisition and add" }));

    await waitFor(() => expect(addOperator).toHaveBeenCalledTimes(1));
    expect(addOperator).toHaveBeenCalledWith("c1", expect.objectContaining({ person_id: "s1", record_acquisition: true }));
    expect(onAdded).toHaveBeenCalled();
  });

  it("cancelling the confirmation records nothing", async () => {
    const { user } = await renderAndSearch([searcher]);

    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Record acquisition and add" })).not.toBeInTheDocument();
    expect(addOperator).not.toHaveBeenCalled();
  });

  it("passes the chosen start date along with the confirmed acquisition", async () => {
    const { user } = await renderAndSearch([searcher]);

    await user.type(screen.getByLabelText("Operator Since"), "2025-09-01");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText(/on 2025-09-01/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Record acquisition and add" }));

    await waitFor(() => expect(addOperator).toHaveBeenCalled());
    expect(addOperator).toHaveBeenCalledWith("c1", expect.objectContaining({ started_on: "2025-09-01", record_acquisition: true }));
  });

  it("will not add someone who already operates the company", async () => {
    await renderAndSearch([person({})], { currentOperatorIds: ["p1"] });

    expect(screen.getByRole("button", { name: "Already an operator" })).toBeDisabled();
  });

  it("shows the server's reason and stays open when adding fails", async () => {
    const { user, onClose } = await renderAndSearch([person({})]);
    vi.mocked(addOperator).mockRejectedValue(new Error("Pat is already an operator of another company."));

    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Pat is already an operator of another company.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
