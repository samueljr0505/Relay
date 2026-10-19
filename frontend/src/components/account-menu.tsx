"use client";

import { useState } from "react";

import { signOutAction } from "@/app/actions";
import Dropdown, { MenuHeading, MenuItem } from "@/components/dropdown";
import { SignedInMember } from "@/features/workspace/api";
import { initialsOf } from "@/lib/initials";

import styles from "./workspace-shell.module.css";
import { Icon } from "./workspace-icon";

/** The signed-in person at the foot of the sidebar; opens a menu with the workspace and Sign out. */
export function AccountMenu({ workspaceName, member }: { workspaceName: string | null; member: SignedInMember | null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const displayName = member?.name ?? member?.team_member_name ?? null;

  return (
    <Dropdown
      label={<>
        <span className={styles.accountAvatar} aria-label={member ? `Signed in as ${member.name ?? member.email}` : "Account"}>{initialsOf(displayName)}</span>
        <span className={styles.accountText}>
          <strong>{displayName}</strong>
          <span>{member ? (member.is_admin ? "Admin" : "Member") : ""}</span>
        </span>
        <span className={styles.accountDots}><Icon name="dots" size={18} /></span>
      </>}
      open={menuOpen}
      onToggle={() => setMenuOpen((current) => !current)}
      onDismiss={() => setMenuOpen(false)}
      variant="account"
      placement="above"
      wrapClassName={styles.accountWrap}
      menuClassName={styles.accountMenu}
    >
      {member && (
        <div className={styles.accountSummary}>
          <span className={styles.accountName}>{displayName}</span>
          <span className={styles.accountEmail}>{member.email}</span>
        </div>
      )}
      <MenuHeading as="span">{workspaceName ?? "Workspace"}{member?.is_admin ? " · Admin" : ""}</MenuHeading>
      <MenuItem disabled={signingOut} onClick={() => { setSigningOut(true); void signOutAction(); }}>
        {signingOut ? "Signing out…" : "Sign out"}
      </MenuItem>
    </Dropdown>
  );
}
