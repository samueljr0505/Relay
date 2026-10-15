"use client";

import styles from "./crm-workspace.module.css";

/**
 * What can be done with the ticked companies. Exiting and reactivating are opposites, so with a mix
 * of active and exited companies neither is offered until the selection is one kind.
 */
export function CompanySelectionBar({ selectedCount, exitedCount, onSetSector, onExit, onReactivate, onDelete }: {
  selectedCount: number;
  exitedCount: number;
  onSetSector: () => void;
  onExit: () => void;
  onReactivate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className={styles.selectionActions}>
      <button type="button" className="light-action" onClick={onSetSector}>Set Sector</button>
      {exitedCount === 0 && <button type="button" className="light-action" onClick={onExit}>Mark as Exited</button>}
      {exitedCount === selectedCount && <button type="button" className="light-action" onClick={onReactivate}>Reactivate</button>}
      {exitedCount > 0 && exitedCount < selectedCount && (
        <button type="button" className="light-action" disabled title="The selection mixes active and exited companies. Select only one kind to mark them exited or reactivate them.">Mark as Exited / Reactivate</button>
      )}
      <button type="button" className="danger-action" onClick={onDelete}>Delete {selectedCount}</button>
    </div>
  );
}
