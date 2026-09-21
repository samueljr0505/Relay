"use client";

import { ReactNode, useEffect, useRef } from "react";

type DropdownProps = {
  /** Contents of the trigger button, rendered with the shared `.control-button` styling. */
  label: ReactNode;
  open: boolean;
  onToggle: () => void;
  onDismiss: () => void;
  /** Extra class for the menu panel, e.g. `column-menu`. */
  menuClassName?: string;
  children: ReactNode;
};

/** Control-row button that reveals a menu panel, dismissed by an outside click or Escape. */
export default function Dropdown({ label, open, onToggle, onDismiss, menuClassName, children }: DropdownProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);

  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!wrapper.current?.contains(event.target as Node)) dismiss.current();
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss.current();
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrapper}>
      <button type="button" className="control-button" aria-expanded={open} aria-haspopup="menu" onClick={onToggle}>
        {label}
      </button>
      {open && <div className={menuClassName ? `dropdown-menu ${menuClassName}` : "dropdown-menu"}>{children}</div>}
    </div>
  );
}
