import styles from "./missing.module.css";

/** Placeholder for a field with no value on file; amber so gaps in a record are easy to spot. */
export function Missing({ children = "Not on file" }: { children?: string }) {
  return <span className={styles.missing}>{children}</span>;
}
