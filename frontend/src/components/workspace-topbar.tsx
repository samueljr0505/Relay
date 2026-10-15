"use client";

import { useState } from "react";

import Dropdown, { MenuHeading, MenuItem } from "@/components/dropdown";
import { TeamMember } from "@/features/people/types";

import styles from "./crm-workspace.module.css";
import { Icon } from "./workspace-icon";

export function WorkspaceTopbar({
  workspaceName,
  teamMembers,
  actingTeamMember,
  onChooseMember,
}: {
  workspaceName: string | null;
  teamMembers: TeamMember[];
  actingTeamMember: TeamMember | null;
  onChooseMember: (memberId: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const initials = actingTeamMember ? actingTeamMember.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase() : "?";

  return (
    <header className={styles.topbar}>
      {workspaceName && <span className={styles.workspaceName}>{workspaceName}</span>}
      <button className={styles.topIcon} aria-label="Notifications"><Icon name="bell" /></button>
      <Dropdown
        label={<><span className={styles.userDot}>{initials}</span><Icon name="chevronDown" size={13} /></>}
        open={menuOpen}
        onToggle={() => setMenuOpen((current) => !current)}
        onDismiss={() => setMenuOpen(false)}
        variant="ghost"
        menuClassName={styles.actingAsMenu}
      >
        <MenuHeading as="span">Acting as</MenuHeading>
        {teamMembers.length === 0 && <MenuHeading>No team members yet.</MenuHeading>}
        {teamMembers.map((member) => (
          <MenuItem key={member.id} selected={member.id === actingTeamMember?.id} onClick={() => { onChooseMember(member.id); setMenuOpen(false); }}>
            {member.name}
          </MenuItem>
        ))}
      </Dropdown>
    </header>
  );
}
