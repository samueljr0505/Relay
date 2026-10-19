export function initialsOf(name: string | null | undefined): string {
  if (!name) return "?";
  return name.split(" ").filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}
