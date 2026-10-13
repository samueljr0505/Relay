/** "Backed", "Invested"...: the word that goes after the firm's name, e.g. "Acme Backed". */
export function firmLabel(workspaceName: string | null, suffix: string): string {
  return workspaceName ? `${workspaceName} ${suffix}` : suffix;
}

/** Replaces a leading "{firm} " in a label with the workspace's name, or drops it until it loads. */
export function withFirmName(label: string, workspaceName: string | null): string {
  return label.startsWith("{firm} ") ? firmLabel(workspaceName, label.slice("{firm} ".length)) : label;
}
