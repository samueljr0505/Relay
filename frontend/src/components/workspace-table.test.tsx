import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Row } from "@/components/crm-workspace-model";
import { TablePager, WorkspaceTable } from "@/components/workspace-table";

const rows: Row[] = [
  { id: "a", name: "Ann Lee", color: "#ccc", values: ["ann@example.com", "Prospect"] },
  { id: "b", name: "Bo Kim", color: "#ccc", values: ["bo@example.com", "Searcher"] },
];

function renderTable(overrides: Partial<Parameters<typeof WorkspaceTable>[0]> = {}) {
  const props = {
    view: "people" as const,
    columns: ["Name", "Email", "ETA Stage"],
    isColumnVisible: () => true,
    rows,
    selectedIds: [] as string[],
    allSelected: false,
    selectAllLabel: "Select all people on this page",
    onToggleAll: vi.fn(),
    onToggleRow: vi.fn(),
    onOpenRow: vi.fn(),
    sortFor: (column: string) => (column === "Email" ? { active: true, arrow: "↑" as const } : null),
    onSort: vi.fn(),
    renderCell: (_row: Row, value: string) => value,
    rowActions: (row: Row, close: () => void) => <button type="button" onClick={close}>Edit {row.name}</button>,
    ...overrides,
  };
  render(<WorkspaceTable {...props} />);
  return { props, user: userEvent.setup() };
}

describe("WorkspaceTable", () => {
  it("shows only the visible columns and a sort button only where a column can be sorted", () => {
    renderTable({ isColumnVisible: (index) => index !== 2 });

    expect(screen.getByRole("columnheader", { name: /Email/ })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /ETA Stage/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Prospect")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort by Email" })).toHaveTextContent("↑");
    expect(screen.queryByRole("button", { name: "Sort by Name" })).not.toBeInTheDocument();
  });

  it("reports sorting, selection and opening with the row's id", async () => {
    const { props, user } = renderTable({ selectedIds: ["b"] });

    await user.click(screen.getByRole("button", { name: "Sort by Email" }));
    expect(props.onSort).toHaveBeenCalledWith("Email");

    expect(screen.getByRole("checkbox", { name: "Select Bo Kim" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Ann Lee" })).not.toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "Select Ann Lee" }));
    expect(props.onToggleRow).toHaveBeenCalledWith("a");

    await user.click(screen.getByRole("checkbox", { name: "Select all people on this page" }));
    expect(props.onToggleAll).toHaveBeenCalled();

    await user.click(screen.getByText("Ann Lee"));
    expect(props.onOpenRow).toHaveBeenCalledWith("a");
  });

  it("renders cells through renderCell", () => {
    renderTable({ renderCell: (_row, value, column) => `${column}=${value}` });

    expect(screen.getByText("Email=ann@example.com")).toBeInTheDocument();
    expect(screen.getByText("ETA Stage=Searcher")).toBeInTheDocument();
  });

  it("opens one row menu at a time and closes it when an action is chosen", async () => {
    const { user } = renderTable();
    const [first, second] = screen.getAllByRole("button", { name: "···" });

    await user.click(first);
    expect(screen.getByRole("button", { name: "Edit Ann Lee" })).toBeInTheDocument();

    await user.click(second);
    expect(screen.queryByRole("button", { name: "Edit Ann Lee" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit Bo Kim" }));
    expect(screen.queryByRole("button", { name: "Edit Bo Kim" })).not.toBeInTheDocument();
  });

  it("has no checkbox or menu for a row without an id", () => {
    renderTable({ rows: [{ name: "Sample", color: "#ccc", values: ["", ""] }] });

    expect(screen.queryByRole("checkbox", { name: "Select Sample" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "···" })).not.toBeInTheDocument();
  });
});

describe("TablePager", () => {
  function renderPager(overrides: Partial<Parameters<typeof TablePager>[0]> = {}) {
    const props = { page: 2, pageSize: 25, pageCount: 3, hasNext: true, shownCount: 25, total: "70", noun: "people", onPage: vi.fn(), onPageSize: vi.fn(), ...overrides };
    render(<TablePager {...props} />);
    return { props, user: userEvent.setup() };
  }

  it("shows the range being displayed", () => {
    renderPager();
    expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 26–50 of 70 people");
  });

  it("shows 0–0 when nothing matches", () => {
    renderPager({ page: 1, shownCount: 0, total: "0", pageCount: 1, hasNext: false });
    expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 0–0 of 0 people");
  });

  it("moves between pages and disables the ends", async () => {
    const { props, user } = renderPager();

    await user.click(screen.getByRole("button", { name: "‹" }));
    expect(props.onPage).toHaveBeenLastCalledWith(1);
    await user.click(screen.getByRole("button", { name: "›" }));
    expect(props.onPage).toHaveBeenLastCalledWith(3);
    await user.click(screen.getByRole("button", { name: "3" }));
    expect(props.onPage).toHaveBeenLastCalledWith(3);
  });

  it("disables previous on the first page and next when there is no more", () => {
    renderPager({ page: 1, hasNext: false, pageCount: 1 });
    expect(screen.getByRole("button", { name: "‹" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "›" })).toBeDisabled();
  });

  it("changes the page size", async () => {
    const { props, user } = renderPager();
    const select = within(screen.getByText(/Per page/)).getByRole("combobox");

    await user.selectOptions(select, "50");
    expect(props.onPageSize).toHaveBeenCalledWith(50);
  });
});
