"use client";

import { useEffect, useRef, useState } from "react";

import { OrganizationRecord } from "@/features/organizations/api";

import styles from "./org-select.module.css";

type OrgSelectProps = {
  id: string;
  organizations: OrganizationRecord[];
  value: string;
  onChange: (organizationId: string) => void;
  onCreate: (name: string) => Promise<void>;
  placeholder: string;
  createLabel: string;
};

/** Searchable linked-record picker: type to filter existing organizations, or create a new one inline. */
export default function OrgSelect({ id, organizations, value, onChange, onCreate, placeholder, createLabel }: OrgSelectProps) {
  const selected = organizations.find((org) => org.id === value);
  const [query, setQuery] = useState(selected?.name ?? "");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  // `organizations` often arrives after mount (async fetch), so the lazy useState initializer
  // above can miss it. Fill the query in once the selected record shows up in the list.
  useEffect(() => {
    if (!value) return;
    const match = organizations.find((org) => org.id === value);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs the picker's text to a record that can arrive well after mount, not a value derivable during render
    if (match) setQuery(match.name);
  }, [organizations, value]);

  const matches = organizations.filter((org) => org.name.toLowerCase().includes(query.trim().toLowerCase()));
  const exactMatch = organizations.some((org) => org.name.toLowerCase() === query.trim().toLowerCase());

  function selectOrg(org: OrganizationRecord) {
    onChange(org.id);
    setQuery(org.name);
    setOpen(false);
  }

  async function handleCreate() {
    const name = query.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      await onCreate(name);
      setQuery(name);
      setOpen(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className={styles.orgSelect} ref={wrapper}>
      <input
        id={id}
        type="text"
        value={query}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          if (value) onChange("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            setOpen(false);
          } else if (event.key === "Enter") {
            event.preventDefault();
            if (matches.length === 1) selectOrg(matches[0]);
            else if (!exactMatch && query.trim()) handleCreate();
          }
        }}
      />
      {open && (
        <div className={styles.menu} role="listbox">
          {matches.map((org) => (
            <button type="button" key={org.id} role="option" aria-selected={org.id === value} onClick={() => selectOrg(org)}>
              {org.name}
            </button>
          ))}
          {matches.length === 0 && <p className={styles.empty}>No matches yet.</p>}
          {query.trim() && !exactMatch && (
            <button type="button" className={styles.create} onClick={handleCreate} disabled={creating}>
              <span>+</span> {creating ? "Creating…" : `${createLabel} "${query.trim()}"`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
