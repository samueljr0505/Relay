"use client";

import { useEffect, useState } from "react";

type ToastMessage = { id: number; text: string; tone: "default" | "error" };

let toasts: ToastMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

export function showToast(text: string, tone: ToastMessage["tone"] = "default") {
  const id = nextId++;
  toasts = [...toasts, { id, text, tone }];
  publish();
  setTimeout(() => {
    toasts = toasts.filter((toast) => toast.id !== id);
    publish();
  }, 3000);
}

/** Mounted once near the app root; renders whatever `showToast` has queued. */
export function ToastHost() {
  const [items, setItems] = useState<ToastMessage[]>(toasts);

  useEffect(() => {
    const listener = () => setItems(toasts);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);

  if (!items.length) return null;
  return (
    <div className="toast-stack">
      {items.map((toast) => <div key={toast.id} className={`toast ${toast.tone === "error" ? "error" : ""}`}>{toast.text}</div>)}
    </div>
  );
}
