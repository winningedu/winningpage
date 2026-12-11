export interface VersionChecker {
  start: () => () => void;
  subscribe: (listener: () => void) => () => void;
  getPendingId: () => string | null;
  // 첫 /version.json 확인이 성공이든 실패든 끝났는지.
  getFirstCheckDone: () => boolean;
}
