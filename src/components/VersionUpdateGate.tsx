import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type { QueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { useLocation } from "react-router";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  claimAutoReload,
  hasAutoReloaded,
  ONCE_PER_SESSION,
} from "@/lib/version/reloadGuard";
import { isReloadUnsafePath } from "@/lib/version/unsafeRoutes";
import { usePendingVersionId } from "@/lib/version/usePendingVersionId";
import type { VersionChecker } from "@/lib/version/versionChecker";

interface VersionUpdateGateProps {
  checker: VersionChecker | null;
  queryClient: QueryClient;
  children: ReactNode;
  reload?: () => void;
}

const reloadDocument = () => window.location.reload();

// 새 배포가 감지되면 닫을 수 없는 안내창을 띄우고, 안전한 다음 화면 이동을 문서 전체 로드로 바꾼다.
export default function VersionUpdateGate({
  checker,
  queryClient,
  children,
  reload = reloadDocument,
}: VersionUpdateGateProps) {
  const pendingId = usePendingVersionId(checker);
  const { pathname } = useLocation();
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

  return (
    <>
      {reloadId === null && children}
      {/* 닫는 길이 없으므로 onOpenChange 를 비운다. 홈 공지 팝업(z-9999)보다 위에 둔다. */}
      <AlertDialog open={pendingId !== null}>
        <AlertDialogPortal>
          <AlertDialogOverlay className="z-10000 print:hidden" />
          <AlertDialogPrimitive.Popup
            data-slot="alert-dialog-content"
            className="fixed top-1/2 left-1/2 z-10000 grid w-full max-w-xs -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none sm:max-w-sm print:hidden [&>*]:min-w-0"
          >
            <AlertDialogHeader>
              <AlertDialogTitle>새 버전이 있어요</AlertDialogTitle>
              <AlertDialogDescription>
                새로고침하면 최신 화면으로 바뀌어요.
                {isReloadUnsafePath(pathname) && " 작성 중인 내용은 사라져요."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction onClick={reload}>확인</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogPrimitive.Popup>
        </AlertDialogPortal>
      </AlertDialog>
    </>
  );
}
