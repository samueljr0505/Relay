"use client";

import { Modal, ModalHeader } from "@/components/ui/modal";
import { TeamMember } from "@/features/people/types";

import styles from "./acting-member-prompt.module.css";

/** Asks who is using the CRM the first time, so everything they record — acquisitions, exits,
 * lifecycle moves, activities — carries a real "logged by" instead of none. There's no login, so
 * this is a per-browser choice that can be changed any time from the avatar menu. It can't be
 * dismissed without choosing, because an unanswered prompt would defeat its purpose. */
export default function ActingMemberPrompt({
  teamMembers,
  onChoose,
}: {
  teamMembers: TeamMember[];
  onChoose: (teamMemberId: string) => void;
}) {
  return (
    <Modal size="dialog" labelledBy="acting-prompt-title" onClose={() => undefined}>
      <ModalHeader id="acting-prompt-title" title="Who's using the CRM?" />
      <p className={styles.lede}>Pick your name so the changes you record are logged under you. You can switch any time from the avatar in the top right.</p>
      <ul className={styles.choiceList}>
        {teamMembers.map((member) => (
          <li key={member.id}>
            <button type="button" className={styles.choiceButton} onClick={() => onChoose(member.id)}>{member.name}</button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
