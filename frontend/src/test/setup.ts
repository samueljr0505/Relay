import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Server actions run on the Next.js server (signing out talks to WorkOS); components only call them.
vi.mock("@/app/actions", () => ({ signOutAction: vi.fn() }));

afterEach(() => {
  // Server-side tests (route handlers) run in Node, without a DOM.
  if (typeof window === "undefined") return;
  cleanup();
  window.localStorage.clear();
});
