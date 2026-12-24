// 프리미엄 알림함 계약(GET /api/premium/notifications).

import { z } from "zod";
import { pageParam } from "#shared/common/pagination.js";

export const premiumNotificationListQuery = z.object({ page: pageParam });

export type PremiumNotification = z.output<typeof premiumNotificationSchema>;

export const premiumNotificationSchema = z.object({
  id: z.string(),
  notificationId: z.string(),
  content: z.string(),
  createdAt: z.string(),
});

export const premiumNotificationListSchema = z.object({
  items: z.array(premiumNotificationSchema),
  total: z.number(),
});
