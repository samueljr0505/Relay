"use client";

import { ReactNode } from "react";

import form from "./form.module.css";
import { Modal, ModalButtons, ModalHeader } from "./modal";

type ConfirmDialogProps = {
  /** Small uppercase label above the title. */
  eyebrow?: string;
  title?: string;
  /** What will happen, e.g. "Delete Jane Doe? This cannot be undone." */
  children: ReactNode;
  /** Extra choices shown under the message, e.g. an opt-in checkbox for a wider clean-up. */
  options?: ReactNode;
  /** Why the last attempt failed; the dialog stays open so it can be read. */
  error?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

/** "Are you sure?" dialog for a destructive action. */
export function ConfirmDialog({ eyebrow = "CONFIRM DELETE", title = "Are you sure?", children, options, error, confirmLabel = "Delete", onCancel, onConfirm }: ConfirmDialogProps) {
  return (
    <Modal size="dialog" confirm role="alertdialog" onClose={onCancel}>
      <ModalHeader eyebrow={eyebrow} title={title} onClose={onCancel} />
      <p>{children}</p>
      {options}
      {error && <p className={form.formError}>{error}</p>}
      <ModalButtons>
        <button type="button" className="light-action" onClick={onCancel}>Cancel</button>
        <button type="button" className="danger-action" onClick={onConfirm}>{confirmLabel}</button>
      </ModalButtons>
    </Modal>
  );
}
