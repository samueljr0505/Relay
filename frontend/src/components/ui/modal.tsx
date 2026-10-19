"use client";

import { FormEvent, ReactNode } from "react";

import { Icon } from "@/components/workspace-icon";
import { cx } from "@/lib/cx";

import styles from "./modal.module.css";

type ModalProps = {
  /** `wide` (700px) and `compact` (520px) are form layouts with a scrolling body; `dialog` is the
   * plain padded box used for short confirmations. */
  size: "wide" | "compact" | "dialog";
  /** Confirmation styling: body text and a destructive action. */
  confirm?: boolean;
  role?: "dialog" | "alertdialog";
  labelledBy?: string;
  /** Called on a backdrop click. Escape handling stays with each modal, since some ignore it while saving. */
  onClose: () => void;
  children: ReactNode;
  /** Rendered beside the dialog inside the backdrop, e.g. `<datalist>`s an input refers to. */
  after?: ReactNode;
};

/** Backdrop + dialog frame shared by every modal. */
export function Modal({ size, confirm, role = "dialog", labelledBy, onClose, children, after }: ModalProps) {
  return (
    <div className={styles.backdrop} onMouseDown={onClose}>
      <section
        className={cx(styles.modal, size !== "dialog" && styles.wide, size === "compact" && styles.compact, confirm && styles.confirm)}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {children}
      </section>
      {after}
    </div>
  );
}

type ModalHeaderProps = {
  /** Id for the title, referenced by the dialog's `labelledBy`. */
  id?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Small uppercase label above the title, e.g. "CONFIRM DELETE". */
  eyebrow?: ReactNode;
  /** Omit for a dialog that must be answered, which then shows no close button. */
  onClose?: () => void;
  closeDisabled?: boolean;
};

export function ModalHeader({ id, title, subtitle, eyebrow, onClose, closeDisabled }: ModalHeaderProps) {
  return (
    <div className={styles.header}>
      <div>
        {eyebrow && <span>{eyebrow}</span>}
        <h2 id={id}>{title}</h2>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {onClose && <button type="button" onClick={onClose} aria-label="Close" disabled={closeDisabled}><Icon name="close" /></button>}
    </div>
  );
}

/** The `<form>` of a `wide`/`compact` modal: holds a `ModalBody` and a `ModalFooter`. */
export function ModalForm({ onSubmit, children }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; children: ReactNode }) {
  return <form onSubmit={onSubmit} className={styles.form}>{children}</form>;
}

/** Scrolling content area of a `wide`/`compact` modal. */
export function ModalBody({ children }: { children: ReactNode }) {
  return <div className={styles.body}>{children}</div>;
}

/** Footer bar: an optional note (or other `start` content) on the left, actions on the right. */
export function ModalFooter({ note, start, children }: { note?: ReactNode; start?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.footer}>
      {note && <span className={styles.note}>{note}</span>}
      {start}
      <ModalButtons>{children}</ModalButtons>
    </div>
  );
}

/** Right-aligned row of modal actions. */
export function ModalButtons({ children }: { children: ReactNode }) {
  return <div className={styles.buttons}>{children}</div>;
}

/** Small muted note text, e.g. "Searching…" under a picker. */
export function ModalNote({ as: Tag = "p", children }: { as?: "p" | "span"; children: ReactNode }) {
  return <Tag className={styles.note}>{children}</Tag>;
}
