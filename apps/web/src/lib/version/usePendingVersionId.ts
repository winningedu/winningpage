import { useSyncExternalStore } from "react";
import type { VersionChecker } from "@/lib/version/types";

const noSubscription = () => () => {};
const noPendingId = () => null;

// 새 배포가 감지되면 그 id, 아니면 null. checker 가 없으면 항상 null.
export function usePendingVersionId(checker: VersionChecker | null) {
  return useSyncExternalStore(
    checker?.subscribe ?? noSubscription,
    checker?.getPendingId ?? noPendingId,
  );
}

const alwaysDone = () => true;

// 첫 /version.json 확인이 끝났는지. checker 가 없으면 확인할 것이 없으므로 바로 끝난 것으로 본다.
export function useFirstCheckDone(checker: VersionChecker | null) {
  return useSyncExternalStore(
    checker?.subscribe ?? noSubscription,
    checker?.getFirstCheckDone ?? alwaysDone,
  );
}
