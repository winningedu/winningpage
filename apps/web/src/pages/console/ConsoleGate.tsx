// /teacher 아래 모든 화면의 입구(스펙 1.5 Boot). me 를 읽어 로그인, 콘솔 권한, 임시 비밀번호 상태를 가른다.
// 임시 비밀번호 상태는 어느 콘솔 화면에서든 첫 비밀번호 화면으로 보내고, 아니면 그 화면에서 /teacher 로 돌려보낸다.
// 콘솔 권한은 없지만 본사 대행 권한이 있는 관리자는 학교 고르기(W5a)로 보낸다.

import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { site } from "@/config/site";
import { CONSOLE_BASE } from "@/pages/console/menu";
import { useProxyTenants } from "@/pages/console/proxy-select/useProxyTenants";
import { ToastProvider } from "@/pages/console/Toast";
import {
  CONSOLE_ME_KEY,
  ConsoleMeContext,
  useConsoleMeQuery,
} from "@/pages/console/useConsoleMe";

const FIRST_PASSWORD_PATH = "/teacher/first-password";
export const PROXY_SELECT_PATH = "/teacher/proxy";

// 첫 비밀번호를 정한 뒤 갈 곳. 이 문과 첫 비밀번호 화면이 둘 다 이동시키므로 같아야 한다.
// 프리미엄의 첫 화면은 12칸 홈이고, 관리자는 거기서 문(AccessGate)이 콘솔로 보낸다.
export function afterFirstPasswordPath() {
  return site.features.premiumSite ? "/" : CONSOLE_BASE;
}

function GateMessage({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-app-section font-bold text-ink-strong">{title}</h1>
      {children}
    </div>
  );
}

export default function ConsoleGate() {
  const query = useConsoleMeQuery();
  const queryClient = useQueryClient();
  const { pathname, search } = useLocation();
  const noaccess = query.data?.state === "noaccess";
  const proxyTenants = useProxyTenants({ enabled: noaccess });
  const value = useMemo(
    () =>
      query.data?.state === "ok"
        ? {
            me: query.data.me,
            reload: () =>
              queryClient.invalidateQueries({ queryKey: CONSOLE_ME_KEY }),
          }
        : null,
    [query.data, queryClient],
  );

  if (query.isError) {
    return (
      <GateMessage title="정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요">
        <Button onClick={() => void query.refetch()}>다시 시도</Button>
      </GateMessage>
    );
  }
  if (!query.data) {
    return <GateMessage title="불러오는 중이에요" />;
  }
  if (query.data.state === "unauth") {
    return (
      <Navigate
        to={`/login?redirect=${encodeURIComponent(pathname + search)}`}
        replace
      />
    );
  }
  if (noaccess) {
    if (proxyTenants.isError) {
      return (
        <GateMessage title="정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요">
          <Button onClick={() => void proxyTenants.refetch()}>다시 시도</Button>
        </GateMessage>
      );
    }
    if (proxyTenants.isPending) {
      return <GateMessage title="불러오는 중이에요" />;
    }
    if (proxyTenants.data) {
      if (pathname !== PROXY_SELECT_PATH) {
        return <Navigate to={PROXY_SELECT_PATH} replace />;
      }
      // 대행을 시작하기 전의 본사 관리자는 me 가 없다. W5a 는 me 없이 그린다.
      return (
        <ConsoleMeContext.Provider value={null}>
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </ConsoleMeContext.Provider>
      );
    }
  }
  if (!value) {
    return (
      <GateMessage title="이용 권한이 없어요">
        <p className="text-app-body text-ink-sub">
          선생님 계정으로 로그인했는지 확인해 주세요.
        </p>
      </GateMessage>
    );
  }

  const mustChange = value.me.mustChangePassword;
  const atFirstPassword = pathname === FIRST_PASSWORD_PATH;
  if (mustChange && !atFirstPassword) {
    return <Navigate to={FIRST_PASSWORD_PATH} replace />;
  }
  if (!mustChange && atFirstPassword) {
    return <Navigate to={afterFirstPasswordPath()} replace />;
  }

  return (
    <ConsoleMeContext.Provider value={value}>
      <ToastProvider>
        <Outlet />
      </ToastProvider>
    </ConsoleMeContext.Provider>
  );
}
