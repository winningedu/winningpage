// vite:preloadError 새로고침과 새 버전 새로고침이 함께 쓰는 무한 새로고침 방지 기록.
export type ReloadClaim = "claimed" | "blocked" | "unavailable";

const KEY = "vite-preload-error-reloaded";
const PRELOAD_WINDOW_MS = 60_000;
// 새 버전 새로고침은 같은 id 로 한 탭에서 한 번만 한다.
export const ONCE_PER_SESSION = Number.POSITIVE_INFINITY;

// 저장값은 { 대상: 새로고침 시각 } 이다. sessionStorage 접근이 막히면 던진다.
function readRecords(): Record<string, number> {
  const raw = sessionStorage.getItem(KEY);
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}");
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

function isRecent(at: number | undefined, windowMs: number) {
  return at !== undefined && Date.now() - at < windowMs;
}

// 기록을 못 읽으면 반복을 막을 수 없으므로 이미 새로고침한 것으로 본다.
export function hasAutoReloaded(target: string, windowMs: number): boolean {
  try {
    return isRecent(readRecords()[target], windowMs);
  } catch {
    return true;
  }
}

export function claimAutoReload(target: string, windowMs: number): ReloadClaim {
  try {
    const records = readRecords();
    if (isRecent(records[target], windowMs)) return "blocked";
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ ...records, [target]: Date.now() }),
    );
    return "claimed";
  } catch {
    return "unavailable";
  }
}

// 배포 직후 옛 번들이 사라진 청크를 받으려다 실패하면 한 번만 새로고침한다.
// sessionStorage 를 못 쓰면(프라이버시 모드) 가드 없이 새로고침한다.
export function handlePreloadError(
  event: Event,
  reload: () => void = () => window.location.reload(),
) {
  if (claimAutoReload(window.location.href, PRELOAD_WINDOW_MS) === "blocked") {
    return;
  }
  event.preventDefault();
  reload();
}
