"use client";

import { ReactNode, useState } from "react";

import Dropdown, { MenuHeading } from "@/components/dropdown";
import form from "@/components/ui/form.module.css";
import { TeamMember } from "@/features/people/types";

import styles from "./person-form-shared.module.css";

/** Suggested lead sources; the field also takes any other text. */
export const LEAD_SOURCES = ["Stanford GSB Referral", "Harvard MBA ETA Conference", "Wharton Inbound", "Searcher Network", "Partner Referral", "Booth Alumni Network", "General Inbound"];

export const MBA_SCHOOLS = ["Stanford GSB", "Harvard Business School", "Wharton", "Kellogg (Northwestern)", "Booth (Chicago)", "Columbia Business School", "MIT Sloan", "Tuck (Dartmouth)"];
export const COUNTRIES = ["United States", "United Kingdom", "Canada", "Germany", "France", "Spain"];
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

function initialsOf(name: string): string {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]);
  return (letters.join("") || name.slice(0, 2)).toUpperCase();
}

/** Picks leads from the current workspace's team, which is the only roster the API will accept. */
export function LeadsPicker({ id, teamMembers, loaded, selected, onToggle }: { id: string; teamMembers: TeamMember[]; loaded: boolean; selected: string[]; onToggle: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const available = teamMembers.filter((member) => !selected.includes(member.name));
  return (
    <div className={styles.leadsPicker} id={id}>
      {selected.map((name) => (
        <span className={styles.leadChip} key={name}>
          <span className={styles.leadAvatar}>{initialsOf(name)}</span>
          {name}
          <button type="button" onClick={() => onToggle(name)} aria-label={`Remove ${name}`}>×</button>
        </span>
      ))}
      <Dropdown variant="link" open={open} onToggle={() => setOpen((current) => !current)} onDismiss={() => setOpen(false)} label={<>+ Add lead</>}>
        {!loaded && <MenuHeading>Loading the team…</MenuHeading>}
        {loaded && teamMembers.length === 0 && <MenuHeading>No team members yet.</MenuHeading>}
        {loaded && teamMembers.length > 0 && available.length === 0 && <MenuHeading>Everyone is already added.</MenuHeading>}
        {available.map((member) => (
          <button type="button" key={member.id} onClick={() => { onToggle(member.name); setOpen(false); }}>
            <span className={styles.leadAvatar}>{initialsOf(member.name)}</span>{member.name}
          </button>
        ))}
      </Dropdown>
    </div>
  );
}
