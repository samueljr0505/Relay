"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";

import { fetchSignedInMember, fetchWorkspace, SignedInMember } from "./api";

type WorkspaceSession = { workspaceName: string | null; member: SignedInMember | null };

const WorkspaceSessionContext = createContext<WorkspaceSession>({ workspaceName: null, member: null });

/** Loads the current workspace and the signed-in person once, so any screen can name the customer
 * instead of hardcoding one and show who is recording changes. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<WorkspaceSession>({ workspaceName: null, member: null });

  useEffect(() => {
    let cancelled = false;
    fetchWorkspace()
      .then((workspace) => { if (!cancelled) setSession((current) => ({ ...current, workspaceName: workspace.name })); })
      .catch(() => undefined);
    fetchSignedInMember()
      .then((member) => { if (!cancelled) setSession((current) => ({ ...current, member })); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  return <WorkspaceSessionContext.Provider value={session}>{children}</WorkspaceSessionContext.Provider>;
}

/** The current workspace's name, or null until it loads or if it can't be read. */
export function useWorkspaceName(): string | null {
  return useContext(WorkspaceSessionContext).workspaceName;
}

/** Who is signed in, or null until it loads or if it can't be read. */
export function useSignedInMember(): SignedInMember | null {
  return useContext(WorkspaceSessionContext).member;
}
