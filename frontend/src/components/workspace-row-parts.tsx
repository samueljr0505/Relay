"use client";

import { ReactNode } from "react";

import { MenuItem } from "@/components/dropdown";

import { Row, View } from "./crm-workspace-model";
import { renderFundCell, renderPeopleCell, renderPlainCell } from "./workspace-table";

/** One table cell: People link out to LinkedIn when the person has a profile, funds and companies format by column. */
export function renderWorkspaceCell(view: View, row: Row, value: string, column: string, linkedinUrl: string | null | undefined): ReactNode {
  if (view === "people") {
    if (column === "LinkedIn" && linkedinUrl) return <a className="linkedin-link" href={linkedinUrl} target="_blank" rel="noreferrer">↗ Profile</a>;
    return renderPeopleCell(row, value, column);
  }
  return view === "funds" ? renderFundCell(value, column) : renderPlainCell(value);
}

/** The row's "..." menu: People can also change stage, everything can be edited and deleted. */
export function renderWorkspaceRowActions({ view, row, close, onUpdateStage, onEdit, onDelete }: {
  view: View;
  row: Row;
  close: () => void;
  onUpdateStage: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string, name: string) => void;
}): ReactNode {
  const id = row.id!;
  return <>
    {view === "people" && <button type="button" onClick={() => { close(); onUpdateStage(id); }}>Update Stage</button>}
    <button type="button" onClick={() => { close(); onEdit(id); }}>Edit</button>
    <MenuItem danger aria-label={`Delete ${row.name}`} onClick={() => { close(); onDelete(id, row.name); }}>Delete</MenuItem>
  </>;
}
