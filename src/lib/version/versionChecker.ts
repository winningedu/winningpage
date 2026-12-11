import { z } from "zod";

export interface VersionChecker {
  start: () => () => void;
  subscribe: (listener: () => void) => () => void;
  getPendingId: () => string | null;
}

const VERSION_URL = "/version.json";
const CHECK_INTERVAL_MS = 120_000;
const versionSchema = z.object({ id: z.string().min(1) });

// 실행 중인 번들의 배포 id 와 서버가 지금 내주는 id 를 비교한다. 롤백이면 서버 id 가 더 옛것이라
// "더 새롭다"가 아니라 "다르다"로 본다.
export function createVersionChecker(runningId: string): VersionChecker {
  const listeners = new Set<() => void>();
  let pendingId: string | null = null;

  async function check() {
    let servedId: string;
    try {
      const response = await fetch(VERSION_URL, { cache: "no-store" });
      if (!response.ok) return;
      servedId = versionSchema.parse(await response.json()).id;
    } catch {
      return;
    }
    const next = servedId === runningId ? null : servedId;
    if (next === pendingId) return;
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
  };
}
