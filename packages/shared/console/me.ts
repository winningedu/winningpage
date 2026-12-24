// GET /api/console/me 응답 계약. 콘솔 셸(apps/web/src/pages/console/useConsoleMe.ts)이 한 번 읽어 아래 화면들에 내려준다.

import { z } from "zod";

export type ConsoleMe = z.output<typeof meResponseSchema>;
export type ConsoleClass = z.output<typeof consoleClassSchema>;

const consoleKindSchema = z.enum(["homeroom", "school_admin", "hq_proxy"]);

const consoleClassSchema = z.object({
  id: z.string(),
  grade: z.string().nullable(),
  name: z.string(),
  group: z.string().nullable(),
  isPrimary: z.boolean(),
});

export const meResponseSchema = z.object({
  kind: consoleKindSchema,
  tenant: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    orgType: z.string(),
    isPremium: z.boolean(),
  }),
  teacher: z
    .object({
      id: z.string(),
      loginId: z.string().nullable(),
      name: z.string(),
      role: z.string(),
    })
    .nullable(),
  classIds: z.array(z.string()),
  classes: z.array(consoleClassSchema),
  proxySession: z
    .object({
      id: z.string(),
      tenantName: z.string(),
      expiresAt: z.string(),
      /** 읽기 전용 사유의 대행. 서버가 쓰기를 403 으로 막는다(결정 116). */
      readOnly: z.boolean(),
    })
    .nullable(),
  mustChangePassword: z.boolean(),
});
