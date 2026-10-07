"use client";

import { TeamMember } from "@/features/people/types";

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
    <div className="modal-backdrop">
      <section className="stitch-modal" role="dialog" aria-modal="true" aria-labelledby="acting-prompt-title">
        <div className="modal-title">
          <div><h2 id="acting-prompt-title">Who&apos;s using the CRM?</h2></div>
        </div>
        <p className="modal-lede">Pick your name so the changes you record are logged under you. You can switch any time from the avatar in the top right.</p>
        <ul className="choice-list">
          {teamMembers.map((member) => (
            <li key={member.id}>
              <button type="button" className="choice-button" onClick={() => onChoose(member.id)}>{member.name}</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
