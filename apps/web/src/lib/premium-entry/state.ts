// 학생 계정 진입의 화면 상태. 탭마다 따로라 sessionStorage 에 둔다.
// client.ts 가 읽으므로 여기서는 client.ts 를 import 하지 않는다.

import {
  PREMIUM_ENTRY_HEADER,
  PREMIUM_ENTRY_ROUTES,
  premiumEntryResponseSchema,
} from "@winning/shared/premium/entry.js";
import type { z } from "zod";

type Entry = z.output<typeof premiumEntryResponseSchema>;

const STORAGE_KEY = "premium-entry";

export function currentEntry(): Entry | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    return premiumEntryResponseSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

export function saveEntry(entry: Entry): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
}

/** 진입 중이고 허용 목록의 라우트면 세션 번호를 싣는다. */
export function prepareEntryRequest(request: Request): void {
  const entry = currentEntry();
  if (!entry) return;
  const { pathname } = new URL(request.url);
  const allowed = PREMIUM_ENTRY_ROUTES.some(
    (route) => route.method === request.method && route.path === pathname,
  );
  if (allowed) request.headers.set(PREMIUM_ENTRY_HEADER, entry.sessionId);
}
