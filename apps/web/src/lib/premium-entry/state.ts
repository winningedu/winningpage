// 학생 계정 진입의 화면 상태. 탭마다 따로라 sessionStorage 에 둔다.
// client.ts 가 읽으므로 여기서는 client.ts 를 import 하지 않는다.

import {
  PREMIUM_ENTRY_HEADER,
  PREMIUM_ENTRY_ROUTES,
  premiumEntryResponseSchema,
} from "@winning/shared/premium/entry.js";
import type { z } from "zod";
import { clearGrowthHandoff } from "@/lib/inquiry/handoff";
import { CONSOLE_BASE } from "@/pages/console/menu";

type Entry = z.output<typeof premiumEntryResponseSchema>;

const STORAGE_KEY = "premium-entry";
const ENDED_KEY = "premium-entry:ended";
export const STUDENT_LIST_PATH = `${CONSOLE_BASE}/students`;
const CONSOLE_ENTRY_PATH = "/api/console/entry";

// 시작, 나가기처럼 진입이 바뀌는 동안 참이다. 그 뒤에는 문서를 새로 읽으므로 풀 일이 없다.
let held = false;

export function holdRequests(): void {
  held = true;
}

/** 시작이나 나가기가 진행 중인지. 연타로 두 번 시작하지 않는 데 쓴다. */
export function requestsHeld(): boolean {
  return held;
}

export function releaseRequests(): void {
  held = false;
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

// 뒤로 가기는 이전 문서를 그대로 되살린다. 앞 학생의 입력이 다음 학생의 것으로 저장되지 않게,
// 그릴 때와 진입이 다르거나 진입이 바뀌는 중에 떠난 문서면 새로 읽는다. 주소창으로 떠난 화면도 같다.
// node 환경 테스트도 이 모듈을 읽으므로 window 를 확인한다.
if (typeof window !== "undefined") {
  const renderedSessionId = currentEntry()?.sessionId;
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    if (held || currentEntry()?.sessionId !== renderedSessionId)
      window.location.reload();
  });
}

export function saveEntry(entry: Entry): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
}

// 저장소가 막힌 브라우저는 읽기와 쓰기에서 던진다. 진입이 없는 것으로 보고 화면을 멈추지 않는다.
// 진입을 시작하는 saveEntry 만 던져서 실패로 알린다.
function readStored(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function removeStored(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // 저장소를 못 쓰면 지울 것도 없다.
  }
}

/** 진입 상태와, 앞 사람의 것이 남는 브라우저 저장소를 비운다. */
export function clearEntry(): void {
  clearGrowthHandoff();
  removeStored(STORAGE_KEY);
}

/**
 * 문서를 새로 읽어 떠난다. 예약된 저장, 화면의 입력, react-query 캐시, 모듈 전역,
 * 날아오던 응답이 문서와 함께 사라진다.
 */
export function leaveDocument(url: string): void {
  holdRequests();
  window.location.replace(url);
}

/** 서버가 끝났다고 답한 진입을 그 자리에서 끝낸다. 진입이 바뀌는 중이면 그 흐름에 맡긴다. */
export function endStudentEntry(): void {
  if (held) return;
  clearEntry();
  try {
    sessionStorage.setItem(ENDED_KEY, "1");
  } catch {
    // 알림 표시를 못 남겨도 떠난다.
  }
  leaveDocument(STUDENT_LIST_PATH);
}

/** 끝난 까닭을 새 문서에서 한 번만 알리기 위한 표시. */
export function takeEndedNotice(): boolean {
  const ended = readStored(ENDED_KEY) !== null;
  removeStored(ENDED_KEY);
  return ended;
}

/** 진입 중이고 허용 목록의 라우트면 세션 번호를 싣는다. 진입이 바뀌는 동안에는 보내지 않는다. */
export function prepareEntryRequest(request: Request): void {
  const { pathname } = new URL(request.url);
  // 앞 화면에 예약된 저장이 헤더 없이(컨설턴트의 것으로) 나가지 않게 여기서 던진다.
  if (held && !pathname.startsWith(CONSOLE_ENTRY_PATH))
    throw new Error("진입이 바뀌는 중이라 요청을 보내지 않아요.");
  const entry = currentEntry();
  if (!entry) {
    // 저장은 남았는데 세션 번호가 없다. 헤더 없이 보내면 컨설턴트의 것으로 처리된다.
    if (
      !pathname.startsWith(CONSOLE_ENTRY_PATH) &&
      readStored(STORAGE_KEY) !== null
    ) {
      endStudentEntry();
      throw new Error("진입 세션 번호가 없어 요청을 보내지 않아요.");
    }
    return;
  }
  const allowed = PREMIUM_ENTRY_ROUTES.some(
    (route) => route.method === request.method && route.path === pathname,
  );
  if (allowed) request.headers.set(PREMIUM_ENTRY_HEADER, entry.sessionId);
}
