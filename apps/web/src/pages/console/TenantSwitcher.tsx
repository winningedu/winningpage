// 본사 대행 중 콘솔 왼쪽 위의 학교 이름. 대행할 수 있는 학교 목록이 있으면 드롭다운이 되고,
// 다른 학교를 고를 때마다 사유를 새로 받아 대행을 끝내고(proxy/end) 다시 시작한다(proxy/start).
// 새 대행이 열리면 이전 학교의 콘솔 데이터를 모두 비우고, 열지 못하면 학교 고르기로 보낸다.

import { type Query, useMutation, useQueryClient } from "@tanstack/react-query";
import { proxyEndResponseSchema } from "@winning/shared/console/proxy/end.js";
import {
  type ProxyStartRequest,
  proxyStartResponseSchema,
} from "@winning/shared/console/proxy/start.js";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/http/client";
import { cn } from "@/lib/utils";
import { PROXY_SELECT_PATH } from "@/pages/console/ConsoleGate";
import { CONSOLE_BASE, findMenuItem } from "@/pages/console/menu";
import ProxyReasonField from "@/pages/console/proxy-select/ProxyReasonField";
import { useProxyTenants } from "@/pages/console/proxy-select/useProxyTenants";
import { useToast } from "@/pages/console/Toast";
import type { Reason } from "@/pages/console/types";
import { CONSOLE_ME_KEY } from "@/pages/console/useConsoleMe";

type Outcome = "switched" | "end-failed" | "start-failed";

interface TenantSwitcherProps {
  current: { id: string; name: string };
  className?: string;
}

const SWITCH_FAILED_STATE = { proxySwitchFailed: true } as const;
const SWITCH_ERROR_MESSAGE = "바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요";

// 학교마다 다른 콘솔 데이터. me 와 대행 가능 학교 목록은 학교와 무관하다.
const isTenantData = (query: Query) =>
  query.queryKey[0] === "console" &&
  query.queryKey[1] !== CONSOLE_ME_KEY[1] &&
  query.queryKey[1] !== "proxy-tenants";

export default function TenantSwitcher({
  current,
  className,
}: TenantSwitcherProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const tenants = useProxyTenants();
  const [target, setTarget] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [reason, setReason] = useState<Reason | null>(null);

  const close = () => {
    setTarget(null);
    setReason(null);
  };

  const switchTenant = useMutation({
    mutationFn: async (body: ProxyStartRequest): Promise<Outcome> => {
      try {
        await api.post("console/proxy/end").json(proxyEndResponseSchema);
      } catch {
        return "end-failed";
      }
      await queryClient.cancelQueries();
      try {
        await api
          .post("console/proxy/start", { json: body })
          .json(proxyStartResponseSchema);
      } catch (error) {
        // 서버가 거절한 시작만 기관 고르기로 보낸다. 응답이 없던 실패는 오류 알림이다.
        if (error instanceof ApiError && error.status !== null) {
          return "start-failed";
        }
        throw error;
      }
      await queryClient.resetQueries({ predicate: isTenantData });
      await queryClient.invalidateQueries({ queryKey: CONSOLE_ME_KEY });
      return "switched";
    },
    onSuccess: (outcome) => {
      if (outcome === "end-failed") {
        toast.show({ tone: "Error", message: SWITCH_ERROR_MESSAGE });
        return;
      }
      if (outcome === "start-failed") {
        queryClient.removeQueries({ predicate: isTenantData });
        close();
        navigate(PROXY_SELECT_PATH, {
          replace: true,
          state: SWITCH_FAILED_STATE,
        });
        return;
      }
      close();
      // 학생 상세처럼 학교에 묶인 주소는 새 학교에서 열 수 없어 콘솔 홈으로 간다.
      navigate(
        findMenuItem(pathname)?.to === pathname ? pathname : CONSOLE_BASE,
        {
          replace: true,
        },
      );
    },
    onError: () => toast.show({ tone: "Error", message: SWITCH_ERROR_MESSAGE }),
  });
  const switching = switchTenant.isPending;

  const change = () => {
    if (!target || !reason) return;
    switchTenant.mutate({ tenantId: target.id, reason });
  };

  const list = tenants.data;

  if (!list?.some((t) => t.id === current.id)) {
    return <p className={cn("break-words", className)}>{current.name}</p>;
  }

  return (
    <>
      <select
        aria-label="기관 바꾸기"
        value={current.id}
        onChange={(e) => {
          const next = list.find((t) => t.id === e.target.value);
          if (next && next.id !== current.id) setTarget(next);
        }}
        className={className}
      >
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open && !switching) close();
        }}
      >
        <DialogContentBox showCloseButton={false}>
          <DialogTitle>기관 바꾸기</DialogTitle>
          <DialogDescription className="break-words">
            {`바꿀 기관: ${target?.name ?? ""}`}
            <br />
            지금 대행은 끝나고, 고른 사유로 새 대행이 시작돼요.
          </DialogDescription>
          <ProxyReasonField reason={reason} onChange={setReason} />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={switching}
              onClick={close}
            >
              취소
            </Button>
            <Button
              type="button"
              disabled={!reason || switching}
              onClick={change}
            >
              바꾸기
            </Button>
          </div>
        </DialogContentBox>
      </Dialog>
    </>
  );
}
