import { useSyncExternalStore } from "react";
import type { VersionChecker } from "@/lib/version/versionChecker";

const noSubscription = () => () => {};
const noPendingId = () => null;

// 새 배포가 감지되면 그 id, 아니면 null. checker 가 없으면 항상 null.
export function usePendingVersionId(checker: VersionChecker | null) {
  return useSyncExternalStore(
    checker?.subscribe ?? noSubscription,
    checker?.getPendingId ?? noPendingId,
  );
}
