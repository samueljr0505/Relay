import styles from "./workspace-shell.module.css";

/** Slim bar above the page content naming the section the user is in. */
export function WorkspaceTopbar({ label }: { label: string }) {
  return (
    <header className={styles.topbar}>
      <span>{label}</span>
    </header>
  );
}
