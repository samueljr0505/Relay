export type Workspace = {
  id: string;
  name: string;
  slug: string;
};

/** The signed-in person, as their workspace knows them. */
export type SignedInMember = {
  name: string | null;
  email: string;
  /** The team member everything they record is attributed to. */
  team_member_id: string;
  team_member_name: string;
  is_admin: boolean;
};

export async function fetchWorkspace(): Promise<Workspace> {
  const response = await fetch("/api/workspace");
  if (!response.ok) throw new Error("Could not load the workspace.");
  return response.json();
}

export async function fetchSignedInMember(): Promise<SignedInMember> {
  const response = await fetch("/api/me");
  if (!response.ok) throw new Error("Could not load your account.");
  return response.json();
}
