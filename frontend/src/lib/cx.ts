/** Joins class names, skipping falsy entries: `cx(styles.tab, active && styles.active)`. */
export function cx(...classNames: (string | false | null | undefined)[]): string {
  return classNames.filter(Boolean).join(" ");
}
