"use client";

import { useState } from "react";

import styles from "./tag-input.module.css";

/** A structured list of short values (e.g. target industries), shown as removable chips. Enter or
 * comma commits the current text as a new tag; Backspace on an empty box removes the last one. */
export default function TagInput({
  id,
  values,
  onChange,
  placeholder,
}: {
  id: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");

  function commit() {
    const cleaned = draft.trim();
    if (cleaned && !values.some((value) => value.toLowerCase() === cleaned.toLowerCase())) {
      onChange([...values, cleaned]);
    }
    setDraft("");
  }

  function removeAt(index: number) {
    onChange(values.filter((_, current) => current !== index));
  }

  return (
    <div className={styles.tagInput} onClick={() => document.getElementById(id)?.focus()}>
      {values.map((value, index) => (
        <span className={styles.chip} key={value}>
          {value}
          <button type="button" onClick={(event) => { event.stopPropagation(); removeAt(index); }} aria-label={`Remove ${value}`}>×</button>
        </span>
      ))}
      <input
        id={id}
        type="text"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            commit();
          } else if (event.key === "Backspace" && !draft && values.length > 0) {
            removeAt(values.length - 1);
          }
        }}
        onBlur={commit}
        placeholder={values.length ? "" : placeholder}
      />
    </div>
  );
}
