// GET /api/site/footer-operator-images
//
// 푸터 운영기관 이미지. 계약은 packages/shared/site/footer-operator-images.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): "footer_operator_images public read"(using is_active).
//   옛 화면이 건 필터(image_url, title, tenant_id 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { footerOperatorImagesResponse } from "@winning/shared/site/footer-operator-images.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "운영기관 이미지를 불러오지 못했습니다.",
  logLabel: "site/footer-operator-images",
});

const COLUMNS = "image_url, title, tenant_id";

export const footerOperatorImages = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("footer_operator_images")
      .select(COLUMNS)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof footerOperatorImagesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
