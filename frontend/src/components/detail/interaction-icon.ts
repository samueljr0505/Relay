import type { IconName } from "@/components/workspace-icon";
import type { InteractionType } from "@/features/people/types";

export const INTERACTION_ICON: Record<InteractionType, IconName> = {
  email: "mail",
  call: "phone",
  meeting: "people",
  note: "note",
  other: "interaction",
};
