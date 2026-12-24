// GET /api/premium/notifications: 알림함(NOTI-007). 요청한 사람이 받은 알림만 최신순으로 준다.

import { DEFAULT_PAGE_SIZE } from "@winning/shared/common/pagination.js";
import {
  premiumNotificationListQuery,
  type premiumNotificationListSchema,
} from "@winning/shared/premium/notification.js";
import type { z } from "zod";
import { readPage } from "#api/_lib/db/readPage.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { premiumMember } from "#api/_lib/premium/access.js";
import { inboxScope } from "#api/_lib/premium/inbox.js";

interface StoredNotification {
  id: string;
  notification_id: string;
  content: string;
  created_at: string;
}

const guard = user({
  unhandledMessage: "알림을 불러오지 못했어요.",
  logLabel: "[premium/notifications]",
  headers: { "Cache-Control": "no-store" },
});

export const notifications = userFactory
  .createApp()
  .get(
    "/",
    guard,
    premiumMember({ console: true }),
    validate("query", premiumNotificationListQuery),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const userId = c.var.user.id;
      const scope = await inboxScope(db, userId);
      const { items, total } = await readPage<StoredNotification>(
        (from, to) => {
          const mine = db
            .from("premium_notifications")
            .select("id, notification_id, content, created_at", {
              count: "exact",
            })
            .eq("recipient_id", userId);
          let visible = scope
            ? mine.in("designation_id", scope.designations)
            : mine;
          if (scope?.materialFilter) {
            visible = visible.or(scope.materialFilter);
          }
          return visible
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to);
        },
        c.req.valid("query").page,
        DEFAULT_PAGE_SIZE,
        "premium notifications",
      );
      return c.json(
        {
          items: items.map((row) => ({
            id: row.id,
            notificationId: row.notification_id,
            content: row.content,
            createdAt: new Date(row.created_at).toISOString(),
          })),
          total,
        } satisfies z.input<typeof premiumNotificationListSchema>,
        200,
      );
    },
  )
  .all("/", methodNotAllowed("GET"));
