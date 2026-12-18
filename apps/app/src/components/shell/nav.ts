import { allows, type Membership } from "@kashcare/shared";
import { BookOpen, Building2, CircleUserRound, ClipboardList, ReceiptIndianRupee, Users, type LucideIcon } from "lucide-react";

import { clientWord } from "@/lib/me";

export type NavItem = { to: string; label: string; Icon: LucideIcon; end?: boolean };

/**
 * The navigation, built from what the user can actually do. A screen appears
 * here only once it exists and their role allows it.
 */
export function navItems(practice: Membership | null, practiceCount: number): NavItem[] {
  const items: NavItem[] = [];
  if (practice && allows(practice.roles, "client", "read")) {
    items.push({ to: `/p/${practice.practiceId}/clients`, label: clientWord(practice), Icon: Users });
  }
  if (practice && allows(practice.roles, "assessment_definition", "read")) {
    items.push({ to: `/p/${practice.practiceId}/assessments`, label: "Assessments", Icon: ClipboardList });
  }
  if (practice && allows(practice.roles, "library_resource", "read", "all")) {
    items.push({ to: `/p/${practice.practiceId}/resources`, label: "Resources", Icon: BookOpen });
  }
  if (practice && allows(practice.roles, "billing", "read", "all")) {
    items.push({ to: `/p/${practice.practiceId}/billing`, label: "Billing", Icon: ReceiptIndianRupee });
  }
  if (practiceCount > 1) items.push({ to: "/", label: "Practices", Icon: Building2, end: true });
  items.push({ to: "/account", label: "Account", Icon: CircleUserRound });
  return items;
}
