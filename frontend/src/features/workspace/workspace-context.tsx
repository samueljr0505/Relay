"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";

import { fetchWorkspace } from "./api";

const WorkspaceNameContext = createContext<string | null>(null);

/** Loads the current workspace once so any screen can name the customer instead of hardcoding one. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchWorkspace()
      .then((workspace) => { if (!cancelled) setName(workspace.name); })
      .catch(() => { if (!cancelled) setName(null); });
    return () => { cancelled = true; };
  }, []);

  return <WorkspaceNameContext.Provider value={name}>{children}</WorkspaceNameContext.Provider>;
}

/** The current workspace's name, or null until it loads or if it can't be read. */
export function useWorkspaceName(): string | null {
  return useContext(WorkspaceNameContext);
}
