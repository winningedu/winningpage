// W5a 학교 고르기(/teacher/proxy). 본사 관리자가 대행할 학교와 사유 하나를 골라 8시간 대행을 시작한다.
// 사이드바 없이 사이트 헤더만 있는 카드 한 장이다. 시작하면 me 를 다시 읽어 대시보드(대행 띠)로 간다.
// 본사 대시보드의 기관 행은 ?tenant=<id>&reason=read_only 로 들어와 미리 골라 두고, 시작은 사용자가 누른다(Q4).

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  type ProxyStartRequest,
  proxyStartResponseSchema,
} from "@winning/shared/console/proxy/start.js";
import {
  PROXY_TENANTS_PAGE_SIZE,
  type ProxyTenant,
  proxyTenantsPageSchema,
} from "@winning/shared/console/proxy/tenants.js";
import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import Pager from "@/components/Pager";
import { Button } from "@/components/ui/button";
import { useListPage, useListParams } from "@/hooks/useServerList";
import { api } from "@/lib/http/client";
import { cn } from "@/lib/utils";
import { useKeywordParam } from "@/pages/admin/shared/useKeywordParam";
import EmptyMessage from "@/pages/console/EmptyMessage";
import Notice from "@/pages/console/Notice";
import ProxyReasonField, {
  REASONS,
} from "@/pages/console/proxy-select/ProxyReasonField";
import { useProxyTenants } from "@/pages/console/proxy-select/useProxyTenants";
import TextField from "@/pages/console/TextField";
import { useToast } from "@/pages/console/Toast";
import type { Reason } from "@/pages/console/types";
import { CONSOLE_ME_KEY } from "@/pages/console/useConsoleMe";

interface TenantRowProps {
  name: string;
  code: string;
  checked: boolean;
  onSelect: () => void;
}

const START_FAILED = "대행을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요";

function TenantRow({ name, code, checked, onSelect }: TenantRowProps) {
  const nameId = useId();
  const codeId = useId();
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-4 py-2",
        checked
          ? "border-primary bg-surface-info"
          : "border-line bg-background",
      )}
    >
      <input
        type="radio"
        name="tenant"
        checked={checked}
        onChange={onSelect}
        aria-labelledby={nameId}
        aria-describedby={codeId}
        className="size-4 accent-primary"
      />
      <span id={nameId} className="text-app-body font-semibold text-ink-strong">
        {name}
      </span>
      <span id={codeId} className="ml-auto text-app-label text-ink-sub">
        {code}
      </span>
    </label>
  );
}

export default function ProxySelectPage() {
  const navigate = useNavigate();
  const switchFailed = (
    useLocation().state as { proxySwitchFailed?: true } | null
  )?.proxySwitchFailed;
  const toast = useToast();
  const queryClient = useQueryClient();
  const tenants = useProxyTenants();
  const [keyword, setKeyword] = useKeywordParam();
  const params = useListParams();
  const { page, q, setPage } = params;
  const search = useQuery({
    // "proxy-tenants" 아래에 두어야 기관을 바꿀 때 지워지지 않는다.
    queryKey: ["console", "proxy-tenants", "search", { page, q }],
    queryFn: ({ signal }) =>
      api
        .get("console/proxy/tenants/search", {
          signal,
          searchParams: { page, ...(q && { q }) },
        })
        .json(proxyTenantsPageSchema),
    placeholderData: keepPreviousData,
    retry: false,
  });
  useListPage(search, params);
  // 검색이나 쪽을 바꿔도 고른 기관이 보이도록 고른 행을 쥔다.
  const [picked, setPicked] = useState<ProxyTenant | null>(null);
  const [searchParams] = useSearchParams();
  const [reason, setReason] = useState<Reason | null>(
    REASONS.find((r) => r.value === searchParams.get("reason"))?.value ?? null,
  );

  // 방금 끝낸 대행 세션이 me 에 남아 있지 않게 다시 읽는다.
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: CONSOLE_ME_KEY });
  }, [queryClient]);

  // 전체 목록은 주소의 ?tenant= 로 받은 기관의 이름을 찾는 데만 쓴다.
  // 주소로 받은 기관이 보기 목록에 없으면 고르지 않은 것으로 본다.
  const chosen =
    picked ??
    tenants.data?.find((t) => t.id === searchParams.get("tenant")) ??
    null;
  const rows = search.data?.items;
  const shown =
    chosen && !rows?.some((t) => t.id === chosen.id)
      ? [chosen, ...(rows ?? [])]
      : (rows ?? []);

  const startProxy = useMutation({
    mutationFn: (body: ProxyStartRequest) =>
      api
        .post("console/proxy/start", { json: body })
        .json(proxyStartResponseSchema),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CONSOLE_ME_KEY });
      navigate("/teacher", { replace: true });
    },
    onError: () => toast.show({ tone: "Error", message: START_FAILED }),
  });

  const start = () => {
    if (!chosen || !reason) return;
    startProxy.mutate({ tenantId: chosen.id, reason });
  };

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
        className="flex w-full max-w-[40rem] flex-col gap-6 rounded-2xl border border-border bg-card p-6 md:p-8"
      >
        <div className="flex flex-col gap-2">
          <h1 className="text-app-title font-bold text-ink-strong">
            대행할 기관 고르기
          </h1>
          <p className="text-app-body text-ink-sub">
            기관을 고르고 대행 사유를 하나 골라 주세요.
          </p>
        </div>

        {switchFailed && (
          <Notice tone="Danger">
            기관을 바꾸지 못했어요. 대행이 끝났으니 기관을 다시 골라 주세요
          </Notice>
        )}

        <TextField
          label="기관 검색"
          placeholder="기관 이름이나 소속코드를 입력하세요"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />

        {search.isError && !search.data && (
          <Notice tone="Danger">
            기관 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
          </Notice>
        )}
        {(rows || chosen) && (
          <div
            className={cn(
              "flex max-h-72 flex-col gap-2 overflow-y-auto",
              search.isPlaceholderData && "opacity-50",
            )}
          >
            {shown.map((t) => (
              <TenantRow
                key={t.id}
                name={t.name}
                code={t.code}
                checked={chosen?.id === t.id}
                onSelect={() => setPicked(t)}
              />
            ))}
            {rows?.length === 0 && (
              <EmptyMessage body="찾는 기관이 없어요. 이름이나 소속코드를 바꿔 보세요" />
            )}
          </div>
        )}
        <Pager
          page={page}
          totalPages={Math.ceil(
            (search.data?.total ?? 0) / PROXY_TENANTS_PAGE_SIZE,
          )}
          onPageChange={setPage}
        />

        <ProxyReasonField reason={reason} onChange={setReason} />

        {chosen && reason && (
          <Notice tone="Info">
            대행은 8시간 뒤 자동으로 끝나요. 모든 조회와 수정은 본사 직원
            이름으로 기록돼요.
          </Notice>
        )}

        <Button
          type="submit"
          disabled={!chosen || !reason || startProxy.isPending}
          className="h-11 rounded-lg text-app-body font-semibold"
        >
          대행 시작
        </Button>
      </form>
    </div>
  );
}
