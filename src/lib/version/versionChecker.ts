import { z } from "zod";
import type { VersionChecker } from "@/lib/version/types";

const VERSION_URL = "/version.json";
const CHECK_INTERVAL_MS = 120_000;
const versionSchema = z.object({ id: z.string().min(1) });

// 실행 중인 번들의 배포 id 와 서버가 지금 내주는 id 를 비교한다. 롤백이면 서버 id 가 더 옛것이라
// "더 새롭다"가 아니라 "다르다"로 본다.
export function createVersionChecker(runningId: string): VersionChecker {
  const listeners = new Set<() => void>();
  let pendingId: string | null = null;
  let firstCheckDone = false;

  async function check() {
    // 확인에 실패하면 서버 id 를 모른 채로 두고 직전 상태를 유지한다.
    let servedId: string | null = null;
    try {
      const response = await fetch(VERSION_URL, { cache: "no-store" });
      if (response.ok) {
        servedId = versionSchema.parse(await response.json()).id;
      }
    } catch {
      // 실패는 갱신 없음으로 본다.
    }
    const next =
      servedId === null ? pendingId : servedId === runningId ? null : servedId;
    const wasFirst = !firstCheckDone;
    firstCheckDone = true;
    if (next === pendingId && !wasFirst) return;
    pendingId = next;
    for (const listener of listeners) listener();
  }

  function start() {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stopTimer = () => clearInterval(timer);
    const startTimer = () => {
      stopTimer();
      if (document.visibilityState === "visible") {
        timer = setInterval(check, CHECK_INTERVAL_MS);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void check();
      startTimer();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
    startTimer();
    void check();

    return () => {
      stopTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
    };
  }

  return {
    start,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPendingId: () => pendingId,
    getFirstCheckDone: () => firstCheckDone,
  };
}
