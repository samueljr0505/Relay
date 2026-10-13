import { useEffect, useState } from "react";

import { fetchTeamMembers } from "./api";
import { TeamMember } from "./types";

/** The current workspace's active team members. Empty until loaded, and when the request fails. */
export function useTeamMembers(): { teamMembers: TeamMember[]; loaded: boolean } {
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchTeamMembers()
      .then((members) => { if (!cancelled) setTeamMembers(members); })
      .catch(() => { if (!cancelled) setTeamMembers([]); })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  return { teamMembers, loaded };
}
