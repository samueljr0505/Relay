const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type Workspace = {
  id: string;
  name: string;
  slug: string;
};

export async function fetchWorkspace(): Promise<Workspace> {
  const response = await fetch(`${apiUrl}/api/workspace`);
  if (!response.ok) throw new Error("Could not load the workspace.");
  return response.json();
}
