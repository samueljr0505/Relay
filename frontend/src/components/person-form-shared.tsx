"use client";

import { ReactNode, useState } from "react";

import Dropdown, { MenuHeading } from "@/components/dropdown";
import form from "@/components/ui/form.module.css";

import styles from "./person-form-shared.module.css";

export const MBA_SCHOOLS = ["Stanford GSB", "Harvard Business School", "Wharton", "Kellogg (Northwestern)", "Booth (Chicago)", "Columbia Business School", "MIT Sloan", "Tuck (Dartmouth)"];
export const COUNTRIES = ["United States", "United Kingdom", "Canada", "Germany", "France", "Spain"];
/** No employee/user model exists yet, so the assignable Endurance team is this fixed roster (matches the
 * fictional team members already used as flavor text elsewhere in the app, e.g. the Search Fund pages). */
export const ENDURANCE_ROSTER = [
  { name: "Alex Vance", initials: "AV" },
  { name: "Claire Sterling", initials: "CS" },
  { name: "Jordan Reed", initials: "JR" },
  { name: "Sarah Jenkins", initials: "SJ" },
];

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeLinkedIn(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function isValidLinkedIn(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return /^(https?:\/\/)?([\w-]+\.)*linkedin\.com\/.+/i.test(trimmed);
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={form.section}>
      <div className={form.sectionHead}><span>{title}</span><i /></div>
      {children}
    </div>
  );
}

export function Field({ label, htmlFor, required, error, children }: { label: string; htmlFor: string; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className={form.field}>
      <label htmlFor={htmlFor}>{label}{required && <span className={form.requiredMark}>*</span>}</label>
      {children}
      {error && <p className={form.fieldError}>{error}</p>}
    </div>
  );
}

export function LeadsPicker({ id, selected, onToggle }: { id: string; selected: string[]; onToggle: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const available = ENDURANCE_ROSTER.filter((lead) => !selected.includes(lead.name));
  return (
    <div className={styles.leadsPicker} id={id}>
      {selected.map((name) => {
        const lead = ENDURANCE_ROSTER.find((entry) => entry.name === name);
        return (
          <span className={styles.leadChip} key={name}>
            <span className={styles.leadAvatar}>{lead?.initials ?? name.slice(0, 2).toUpperCase()}</span>
            {name}
            <button type="button" onClick={() => onToggle(name)} aria-label={`Remove ${name}`}>×</button>
          </span>
        );
      })}
      <Dropdown variant="link" open={open} onToggle={() => setOpen((current) => !current)} onDismiss={() => setOpen(false)} label={<>+ Add lead</>}>
        {available.length === 0 && <MenuHeading>Everyone is already added.</MenuHeading>}
        {available.map((lead) => (
          <button type="button" key={lead.name} onClick={() => { onToggle(lead.name); setOpen(false); }}>
            <span className={styles.leadAvatar}>{lead.initials}</span>{lead.name}
          </button>
        ))}
      </Dropdown>
    </div>
  );
}
