/**
 * Workspace roles and the permission matrix.
 * The API enforces these on every request; clients use them only to decide what to show.
 */
export const ROLES = [
  "OWNER",
  "ADMIN",
  "EDITOR",
  "PHOTOGRAPHER",
  "VIDEO_EDITOR",
  "COLORIST",
  "REVIEWER",
  "VIEWER",
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "workspace.manage",
  "workspace.billing",
  "members.invite",
  "members.manage",
  "project.create",
  "project.edit",
  "project.delete",
  "project.view",
  "media.upload",
  "media.delete",
  "media.view",
  "export.create",
  "ai.run",
  "review.comment",
  "review.approve",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const viewer: Permission[] = ["project.view", "media.view"];
const reviewer: Permission[] = [...viewer, "review.comment", "review.approve"];
const creative: Permission[] = [
  ...viewer,
  "review.comment",
  "project.create",
  "project.edit",
  "media.upload",
  "export.create",
  "ai.run",
];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set(PERMISSIONS),
  ADMIN: new Set(PERMISSIONS.filter((p) => p !== "workspace.billing")),
  EDITOR: new Set<Permission>([...creative, "media.delete", "project.delete", "review.approve"]),
  PHOTOGRAPHER: new Set(creative),
  VIDEO_EDITOR: new Set(creative),
  COLORIST: new Set(creative),
  REVIEWER: new Set(reviewer),
  VIEWER: new Set(viewer),
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/** Roles an actor may assign: never above their own rank, and only OWNER creates OWNERs. */
const RANK: Record<Role, number> = {
  OWNER: 100,
  ADMIN: 80,
  EDITOR: 60,
  PHOTOGRAPHER: 50,
  VIDEO_EDITOR: 50,
  COLORIST: 50,
  REVIEWER: 20,
  VIEWER: 10,
};
export function canAssignRole(actor: Role, target: Role): boolean {
  if (!can(actor, "members.manage") && !can(actor, "members.invite")) return false;
  if (target === "OWNER") return actor === "OWNER";
  return RANK[actor] >= RANK[target];
}
