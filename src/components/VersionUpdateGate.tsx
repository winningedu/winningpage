import type { QueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import {
  claimAutoReload,
  hasAutoReloaded,
  ONCE_PER_SESSION,
} from "@/lib/version/reloadGuard";
import { isReloadUnsafePath } from "@/lib/version/unsafeRoutes";
import type { VersionChecker } from "@/lib/version/versionChecker";

interface VersionUpdateGateProps {
  checker: VersionChecker | null;
  queryClient: QueryClient;
  children: ReactNode;
  reload?: () => void;
}

const noSubscription = () => () => {};
const noPendingId = () => null;
const reloadDocument = () => window.location.reload();

// 새 배포가 감지되면 배너를 띄우고, 안전한 다음 화면 이동을 문서 전체 로드로 바꾼다.
export default function VersionUpdateGate({
  checker,
  queryClient,
  children,
  reload = reloadDocument,
}: VersionUpdateGateProps) {
  const pendingId = useSyncExternalStore(
    checker?.subscribe ?? noSubscription,
    checker?.getPendingId ?? noPendingId,
  );
  const { pathname } = useLocation();
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [navigation, setNavigation] = useState<{
    pathname: string;
    reloadId: string | null;
  }>({ pathname, reloadId: null });

  // 이동한 화면이 마운트되며 요청을 보내기 전에 렌더 중에 판정한다.
  if (navigation.pathname !== pathname) {
    const canReload =
      pendingId !== null &&
      queryClient.isMutating() === 0 &&
      !isReloadUnsafePath(navigation.pathname) &&
      !isReloadUnsafePath(pathname) &&
      !hasAutoReloaded(pendingId, ONCE_PER_SESSION);
    setNavigation({ pathname, reloadId: canReload ? pendingId : null });
  }

  const { reloadId } = navigation;
  useEffect(() => {
    if (reloadId === null) return;
    // 기록에 실패하면 반복을 막을 수 없으므로 새로고침하지 않고 화면을 그린다.
    if (claimAutoReload(reloadId, ONCE_PER_SESSION) === "claimed") {
      reload();
    } else {
      setNavigation((current) => ({ ...current, reloadId: null }));
    }
  }, [reloadId, reload]);

  const showBanner = pendingId !== null && pendingId !== dismissedId;

  return (
    <>
      {reloadId === null && children}
      {/* 내용이 바뀌는 것을 보조기기가 읽도록 live region 은 늘 둔다. */}
      <div
        role="status"
        className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-xl print:hidden"
      >
        {showBanner && (
          <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg">
            <p className="min-w-0 flex-1 basis-56 text-app-body">
              새 버전이 있어요. 새로고침하면 최신 화면으로 바뀌어요.
              {isReloadUnsafePath(pathname) && " 작성 중인 내용은 사라져요."}
            </p>
            <Button variant="ghost" onClick={() => setDismissedId(pendingId)}>
              나중에
            </Button>
            <Button onClick={reload}>지금 새로고침</Button>
          </div>
        )}
      </div>
    </>
  );
}
