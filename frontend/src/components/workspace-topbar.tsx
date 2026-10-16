"use client";

import { useState } from "react";

import { signOutAction } from "@/app/actions";
import Dropdown, { MenuHeading, MenuItem } from "@/components/dropdown";
import { SignedInMember } from "@/features/workspace/api";

import styles from "./crm-workspace.module.css";
import { Icon } from "./workspace-icon";

function initialsOf(member: SignedInMember | null): string {
  const name = member?.name ?? member?.team_member_name;
  if (!name) return "?";
  return name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();
}

export function WorkspaceTopbar({ workspaceName, member }: { workspaceName: string | null; member: SignedInMember | null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  return (
    <header className={styles.topbar}>
      {workspaceName && <span className={styles.workspaceName}>{workspaceName}</span>}
      <button className={styles.topIcon} aria-label="Notifications"><Icon name="bell" /></button>
      <Dropdown
        label={<><span className={styles.userDot} aria-label={member ? `Signed in as ${member.name ?? member.email}` : "Account"}>{initialsOf(member)}</span><Icon name="chevronDown" size={13} /></>}
        open={menuOpen}
        onToggle={() => setMenuOpen((current) => !current)}
        onDismiss={() => setMenuOpen(false)}
        variant="ghost"
        menuClassName={styles.accountMenu}
      >
        {member && (
          <div className={styles.accountSummary}>
            <span className={styles.accountName}>{member.name ?? member.team_member_name}</span>
            <span className={styles.accountEmail}>{member.email}</span>
          </div>
        )}
        <MenuHeading as="span">{workspaceName ?? "Workspace"}{member?.is_admin ? " · Admin" : ""}</MenuHeading>
        <MenuItem disabled={signingOut} onClick={() => { setSigningOut(true); void signOutAction(); }}>
          {signingOut ? "Signing out…" : "Sign out"}
        </MenuItem>
      </Dropdown>
    </header>
  );
}
