export type NavIconKey =
  | "dashboard"
  | "ai"
  | "habits"
  | "tasks"
  | "calendar"
  | "goals"
  | "reviews"
  | "progress"
  | "health"
  | "finances"
  | "year"
  | "content"
  | "vision"
  | "resources"
  | "settings"
  | "plus"
  | "more";

export interface NavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon: NavIconKey;
  group: "plan" | "track" | "create" | "system";
}

export const NAV_GROUPS: ReadonlyArray<{
  id: "plan" | "track" | "create";
  label: string;
  items: ReadonlyArray<NavItem>;
}> = [
  {
    id: "plan",
    label: "Plan",
    items: [
      { href: "/dashboard", label: "Dashboard", shortLabel: "Today", icon: "dashboard", group: "plan" },
      { href: "/ai", label: "TRCKR AI", shortLabel: "AI", icon: "ai", group: "plan" },
      { href: "/habits", label: "Habits", icon: "habits", group: "plan" },
      { href: "/tasks", label: "Tasks", icon: "tasks", group: "plan" },
      { href: "/calendar", label: "Calendar", icon: "calendar", group: "plan" },
      { href: "/goals", label: "Goals", icon: "goals", group: "plan" },
      { href: "/monthly-reset", label: "Monthly reset", icon: "reviews", group: "plan" },
    ],
  },
  {
    id: "track",
    label: "Track",
    items: [
      { href: "/progress", label: "Progress", icon: "progress", group: "track" },
      { href: "/health", label: "Health", icon: "health", group: "track" },
      { href: "/finances", label: "Finances", icon: "finances", group: "track" },
      { href: "/year", label: "Year garden", icon: "year", group: "track" },
    ],
  },
  {
    id: "create",
    label: "Create",
    items: [
      { href: "/content", label: "Content", icon: "content", group: "create" },
      { href: "/vision", label: "Vision board", icon: "vision", group: "create" },
      { href: "/resources", label: "Resources", icon: "resources", group: "create" },
    ],
  },
];

export const SETTINGS_NAV_ITEM: NavItem = {
  href: "/settings",
  label: "Settings",
  icon: "settings",
  group: "system",
};

export const ALL_NAV_ITEMS: ReadonlyArray<NavItem> = [
  ...NAV_GROUPS.flatMap((group) => group.items),
  SETTINGS_NAV_ITEM,
];

export const MOBILE_MORE_ITEMS: ReadonlyArray<NavItem> = [
  ...ALL_NAV_ITEMS.filter(
    (item) =>
      item.href !== "/dashboard" &&
      item.href !== "/calendar" &&
      item.href !== "/progress",
  ),
];

export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getPageTitle(pathname: string): string {
  const match = ALL_NAV_ITEMS.find((item) => isNavActive(pathname, item.href));
  return match?.label ?? "TRCKR";
}
