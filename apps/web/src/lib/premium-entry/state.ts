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
const CONSOLE_ENTRY_PATH = "/api/console/entry";

// 시작, 나가기처럼 진입이 바뀌는 동안 참이다. 그 뒤에는 문서를 새로 읽으므로 풀 일이 없다.
let held = false;

export function holdRequests(): void {
  held = true;
}

export function releaseRequests(): void {
  held = false;
}

export function requestsHeld(): boolean {
  return held;
}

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

/** 진입 중이고 허용 목록의 라우트면 세션 번호를 싣는다. 진입이 바뀌는 동안에는 보내지 않는다. */
export function prepareEntryRequest(request: Request): void {
  const { pathname } = new URL(request.url);
  // 앞 화면에 예약된 저장이 헤더 없이(컨설턴트의 것으로) 나가지 않게 여기서 던진다.
  if (held && !pathname.startsWith(CONSOLE_ENTRY_PATH))
    throw new Error("진입이 바뀌는 중이라 요청을 보내지 않아요.");
  const entry = currentEntry();
  if (!entry) return;
  const allowed = PREMIUM_ENTRY_ROUTES.some(
    (route) => route.method === request.method && route.path === pathname,
  );
  if (allowed) request.headers.set(PREMIUM_ENTRY_HEADER, entry.sessionId);
}
