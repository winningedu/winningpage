// 관리자 계정, 권한 묶음 화면의 HTTP 호출(/api/admin/staff, /api/admin/roles). 계약은 B10 계약서.

import {
  type InviteInput,
  type InviteResult,
  inviteResultSchema,
} from "@winning/shared/invite-member/contract.js";
import {
  type RoleBodyInput,
  type RoleWithPermissions,
  roleSchema,
  rolesListSchema,
  roleWithPermissionsSchema,
} from "@winning/shared/roles/contract.js";
import {
  type DirectoryRow,
  directoryRowSchema,
  type PermissionItem,
  type RoleOption,
  staffListSchema,
  staffStatusSchema,
} from "@winning/shared/staff/contract.js";
import {
  type StaffPatchInput,
  savedItemsSchema,
  staffDetailSchema,
} from "@winning/shared/staff/detail.js";
import { api } from "@/lib/http/client";

export type { Level, Resource } from "@winning/shared/staff/contract.js";
export type { DirectoryRow, InviteResult, PermissionItem, RoleOption };
export { staffStatusSchema };

export const staffKeys = {
  all: ["admin", "staff"] as const,
  list: ["admin", "staff", "list"] as const,
  detail: (id: string) => ["admin", "staff", "detail", id] as const,
};

const opts = (signal?: AbortSignal) => (signal ? { signal } : {});

export const fetchStaffList = (signal?: AbortSignal) =>
  api.get("admin/staff", opts(signal)).json(staffListSchema);

export const fetchStaffDetail = (profileId: string, signal?: AbortSignal) =>
  api
    .get(`admin/staff/${encodeURIComponent(profileId)}`, opts(signal))
    .json(staffDetailSchema);

export const patchStaff = (profileId: string, body: StaffPatchInput) =>
  api
    .patch(`admin/staff/${encodeURIComponent(profileId)}`, { json: body })
    .json(directoryRowSchema);

export const putStaffPermissions = (
  profileId: string,
  items: PermissionItem[],
  reason: string,
) =>
  api
    .put(`admin/staff/${encodeURIComponent(profileId)}/permissions`, {
      json: { items, reason },
    })
    .json(savedItemsSchema);

export const postInvite = (body: InviteInput) =>
  api.post("admin/invite-member", { json: body }).json(inviteResultSchema);

// ---------------------------------------------------------------------------
// 권한 묶음(adminRoles)
// ---------------------------------------------------------------------------

export type { RoleWithPermissions };
export const roleKeys = {
  all: ["admin", "roles"] as const,
  list: ["admin", "roles", "list"] as const,
  detail: (id: string) => ["admin", "roles", "detail", id] as const,
};

const roleUrl = (id: string) => `admin/roles/${encodeURIComponent(id)}`;

export const fetchRoles = (
  signal?: AbortSignal,
  { page = 1, q = "" }: { page?: number; q?: string } = {},
) =>
  api
    .get("admin/roles", {
      ...opts(signal),
      searchParams: { page, ...(q && { q }) },
    })
    .json(rolesListSchema);

export const deleteRole = (id: string, reason: string) =>
  api.delete(roleUrl(id), { json: { reason } });

export const fetchRole = (id: string, signal?: AbortSignal) =>
  api.get(roleUrl(id), opts(signal)).json(roleWithPermissionsSchema);

export const postRole = (body: RoleBodyInput) =>
  api.post("admin/roles", { json: body }).json(roleSchema);

export const patchRole = (id: string, body: RoleBodyInput) =>
  api.patch(roleUrl(id), { json: body }).json(roleSchema);

export const putRolePermissions = (
  id: string,
  items: PermissionItem[],
  reason: string,
) =>
  api
    .put(`${roleUrl(id)}/permissions`, { json: { items, reason } })
    .json(savedItemsSchema);
