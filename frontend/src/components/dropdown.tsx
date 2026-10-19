"use client";

import { ButtonHTMLAttributes, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cx } from "@/lib/cx";

import styles from "./dropdown.module.css";

type DropdownProps = {
  /** Contents of the trigger button. */
  label: ReactNode;
  /** How the trigger looks where it sits; see `dropdown.module.css`. */
  variant?: "default" | "ghost" | "icon" | "link" | "inline" | "subtle" | "account";
  open: boolean;
  onToggle: () => void;
  onDismiss: () => void;
  /** Extra class for the menu panel, from the caller's own module (e.g. a wider min-width). */
  menuClassName?: string;
  /** Extra class for the element wrapping the trigger, e.g. to stretch it across a sidebar. */
  wrapClassName?: string;
  /** Which side of the trigger the panel opens on; "above" (aligned to the trigger's left edge) for triggers at the bottom-left of the screen. */
  placement?: "below" | "above";
  children: ReactNode;
};

/**
 * Control-row button that reveals a menu panel, dismissed by an outside click or Escape.
 *
 * The panel is rendered in a portal on `document.body`, positioned from the trigger's own
 * bounding rect, rather than as an absolutely-positioned child of the trigger. A dropdown
 * inside a horizontally-scrolling container (e.g. a wide table) would otherwise get clipped:
 * setting `overflow-x` on an ancestor forces `overflow-y` to compute as `auto` too, which clips
 * anything positioned outside that container's own bounds.
 */
export default function Dropdown({ label, variant = "default", open, onToggle, onDismiss, menuClassName, wrapClassName, placement = "below", children }: DropdownProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  const [position, setPosition] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null);

  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useLayoutEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the last computed position when closing; recomputed fresh from the DOM on every open
      setPosition(null);
      return;
    }
    function updatePosition() {
      const rect = wrapper.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition(placement === "above"
        ? { bottom: window.innerHeight - rect.top + 5, left: rect.left }
        : { top: rect.bottom + 5, right: window.innerWidth - rect.right });
    }
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, placement]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (wrapper.current?.contains(target) || menuRef.current?.contains(target)) return;
      dismiss.current();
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
    <div className={cx(styles.wrap, wrapClassName)} ref={wrapper}>
      <button type="button" className={cx(styles.trigger, variant !== "default" && styles[variant])} aria-expanded={open} aria-haspopup="menu" onClick={onToggle}>
        {label}
      </button>
      {open && position && createPortal(
        <div ref={menuRef} className={cx(styles.menu, menuClassName)} style={{ position: "fixed", top: position.top, bottom: position.bottom, left: position.left, right: position.right }}>
          {children}
        </div>,
        document.body,
      )}
    </div>
  );
}

/** A menu entry. `danger` for destructive actions, `selected` for the current choice. */
export function MenuItem({ danger, selected, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean; selected?: boolean }) {
  return <button type="button" className={cx(danger && styles.danger, selected && styles.selected, className) || undefined} {...props} />;
}

/** Small uppercase caption inside a menu, e.g. "Visible columns". */
export function MenuHeading({ as: Tag = "p", className, children }: { as?: "p" | "span"; className?: string; children: ReactNode }) {
  return <Tag className={cx(styles.heading, className)}>{children}</Tag>;
}
