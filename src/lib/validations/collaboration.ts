import { z } from "zod";

export const INVITABLE_ROLES = ["editor", "viewer"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const createInvitationSchema = z.object({
  role: z.enum(INVITABLE_ROLES, {
    message: "邀請角色僅允許編輯者或檢視者",
  }),
  expiresInDays: z.coerce
    .number({ message: "有效天數須為整數" })
    .int("有效天數須為整數")
    .min(1, "有效期限至少 1 天")
    .max(30, "有效期限不可超過 30 天")
    .default(7),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(INVITABLE_ROLES, {
    message: "角色僅可變更為編輯者或檢視者",
  }),
});

export type CreateInvitationInput = z.input<typeof createInvitationSchema>;
export type UpdateMemberRoleInput = z.input<typeof updateMemberRoleSchema>;
