import { useState } from "react";

import { SearchFundRecord } from "@/features/search-funds/types";

import { bulkDeleteMessage, DeleteKind, deleteOneMessage, fundCompaniesNote } from "./crm-workspace-model";
import { showToast } from "./toast";

type Selection = { ids: string[]; drop: (ids: string[]) => void };

const DELETED_TOAST: Record<DeleteKind, [string, string]> = {
  people: ["Person deleted.", "People deleted."],
  funds: ["Search fund deleted.", "Search funds deleted."],
  companies: ["Operating company deleted.", "Operating companies deleted."],
};

/** The delete confirmation shared by the three tables: what is pending, why a try failed, and the delete itself. */
export function useDeleteFlow({ selections, remove, fundRecords, onDeleted }: {
  selections: Record<DeleteKind, Selection>;
  remove: Record<DeleteKind, (ids: string[]) => Promise<unknown>>;
  fundRecords: SearchFundRecord[];
  /** Called once the records are gone, so the caller can close a detail page that showed one of them. */
  onDeleted: (kind: DeleteKind, ids: string[]) => void;
}) {
  const [pendingDelete, setPendingDelete] = useState<{ kind: DeleteKind; ids: string[]; message: string } | null>(null);
  const [deleteError, setDeleteError] = useState("");

  function request(kind: DeleteKind, ids: string[], message: string) {
    setDeleteError("");
    setPendingDelete({ kind, ids, message });
  }
  function deleteSelected(kind: DeleteKind) {
    const { ids } = selections[kind];
    if (ids.length) request(kind, ids, bulkDeleteMessage(kind, ids.length));
  }
  function deleteOnePerson(personId: string, name: string) {
    request("people", [personId], deleteOneMessage(name));
  }
  function deleteOneFund(organizationId: string, name: string) {
    const portfolio = fundRecords.find((fund) => fund.organization_id === organizationId)?.portfolio_companies ?? [];
    request("funds", [organizationId], deleteOneMessage(name, fundCompaniesNote(portfolio.map((company) => company.name))));
  }
  function deleteOneCompany(organizationId: string, name: string) {
    request("companies", [organizationId], deleteOneMessage(name));
  }
  async function confirmDelete() {
    if (!pendingDelete) return;
    const { kind, ids } = pendingDelete;
    setDeleteError("");
    try {
      await remove[kind](ids);
      selections[kind].drop(ids);
      onDeleted(kind, ids);
      showToast(DELETED_TOAST[kind][ids.length > 1 ? 1 : 0]);
      setPendingDelete(null);
    } catch (error) {
      // Stay open so the reason (e.g. a fund that still has people linked) is visible.
      setDeleteError(error instanceof Error ? error.message : "Could not delete.");
    }
  }

  return { pendingDelete, deleteError, cancelDelete: () => setPendingDelete(null), confirmDelete, deleteSelected, deleteOnePerson, deleteOneFund, deleteOneCompany };
}
