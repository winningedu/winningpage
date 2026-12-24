import { ymdIn } from "@winning/core/time/day.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import { parsePage } from "@winning/shared/common/pagination.js";
import { Download, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  keys,
  reportMentorError,
  useLoadErrorToast,
  useMentorApplicationList,
  useMentorExport,
  useResetMentorList,
} from "@/pages/admin/mentor/api";
import { MENTOR_APPLICATIONS_PATH } from "@/pages/admin/mentor/paths";
import type {
  MentorApplicationRow,
  MentorApplicationsAdminProps,
} from "@/pages/admin/mentor/types";
import { AdminTable } from "@/pages/admin/shared/AdminEngine";
import { toastWarning } from "@/pages/admin/shared/adminToast";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import { useKeywordParam } from "@/pages/admin/shared/useKeywordParam";
import { useListSkeleton } from "@/pages/admin/shared/useListSkeleton";

const SEARCH_DEBOUNCE_MS = 300;

export default function MentorApplicationList({
  config,
}: MentorApplicationsAdminProps) {
  const navigate = useNavigate();
  const location = useLocation();
  // 검색어와 쪽 번호는 주소에 둬서 상세에서 돌아오면 그대로 살아난다.
  const [searchParams, setSearchParams] = useSearchParams();
  const [keyword, setKeyword] = useKeywordParam();
  const page = parsePage(searchParams.get("page"));
  // 서버에는 입력이 멈춘 뒤의 검색어를 보낸다. 쪽은 검색어가 같아진 뒤에 따라간다.
  const urlQ = (searchParams.get("q") ?? "").trim();
  const [q, setSentQ] = useState(urlQ);
  useEffect(() => {
    const timer = setTimeout(() => setSentQ(urlQ), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [urlQ]);
  const [sentPage, setSentPage] = useState(page);
  if (urlQ === q && sentPage !== page) setSentPage(page);
  const query = useMentorApplicationList(q, sentPage);
  // 스켈레톤은 처음 열 때와 초기화 때만 보인다. 검색 중에는 이전 결과를 흐리게 둔다.
  const firstSkeleton = useListSkeleton(query, keys.list(q, sentPage));
  const [opened, setOpened] = useState(false);
  const showSkeleton = opened ? query.isPending : firstSkeleton;
  if (!showSkeleton && !opened) setOpened(true);
  const resetList = useResetMentorList();
  const exportFile = useMentorExport();
  useLoadErrorToast(`${config.title} 조회 실패`, query.error);

  // 개인정보 반출 게이트 (QA 270, 228).
  const { requestAccess, gate } = useSensitiveActionGate();

  const rows: MentorApplicationRow[] = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  // 행 번호는 보이는 행의 쪽을 따른다.
  const [rowsPage, setRowsPage] = useState(page);
  if (!query.isPlaceholderData && rowsPage !== sentPage) setRowsPage(sentPage);
  const missingPage =
    sentPage > 1 && !query.isPlaceholderData && !rows.length && total > 0;
  useEffect(() => {
    if (!missingPage) return;
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.delete("page");
        return params;
      },
      { replace: true },
    );
  }, [missingPage, setSearchParams]);

  function setPage(next: number) {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next > 1) params.set("page", String(next));
        else params.delete("page");
        return params;
      },
      { replace: true },
    );
  }

  // QA 270, 228: 멘토 신청 내역 다운로드. 목록은 휴대폰을 maskedPhone 으로 가리지만
  // 게이트를 통과한 파일에는 원본을 담는다(MembersAdmin.exportMembers 와 같은 판단).
  async function exportApplications() {
    const columns = config.columns.map((column) =>
      column.type === "maskedPhone" ? { ...column, type: undefined } : column,
    );

    // 목록 응답은 가려져 있다. 같은 검색어의 원본을 서버에서 받는다.
    try {
      const { items } = await exportFile.mutateAsync(q);
      downloadCsv(
        `${config.title}_${ymdIn(new Date(), browserTimeZone())}.csv`,
        items as unknown as Record<string, unknown>[],
        columns,
      );
    } catch (error) {
      reportMentorError(`${config.title} 다운로드 실패`, error);
    }
  }

  function requestExport() {
    if (rows.length === 0) {
      toastWarning("내보낼 데이터가 없습니다.");
      return;
    }

    requestAccess({
      action: "download",
      resourceKey: "mentorApplications",
      title: "멘토 신청 내역 다운로드",
      description: `멘토 지원자 ${total.toLocaleString()}건의 개인정보(이름, 대학, 휴대폰)가 CSV 파일로 저장됩니다.`,
      rowCount: total,
      onGranted: exportApplications,
    });
  }

  return (
    <div>
      {gate}

      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => void resetList()}
            >
              <RefreshCw aria-hidden="true" />
              초기화
            </Button>

            <Button
              type="button"
              variant="outline"
              size="lg"
              // 이전 결과가 보이는 동안에는 건수와 파일이 어긋난다.
              disabled={query.isPlaceholderData}
              onClick={requestExport}
            >
              <Download aria-hidden="true" />
              엑셀 다운로드
            </Button>
          </div>

          <Input
            aria-label="신청 내역 검색"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={config.searchPlaceholder}
            className="h-9 w-80"
          />
        </div>

        <h1 className="mt-4 text-xl font-semibold">{config.title}</h1>
      </div>

      {showSkeleton || missingPage ? (
        <AdminTableSkeleton
          // 번호 + 설정 열 + 관리, AdminTable 머리글과 같다.
          columns={config.columns.length + 2}
          label="멘토 신청 목록을 불러오는 중입니다."
        />
      ) : (
        <div
          aria-busy={query.isPlaceholderData}
          className={query.isPlaceholderData ? "opacity-60" : undefined}
        >
          <AdminTable
            config={{ ...config, serverPaginate: true }}
            rows={rows}
            totalCount={total}
            rowsPage={rowsPage}
            page={page}
            setPage={(updater) => {
              // 이전 쪽이 보이는 동안 다시 누르면 한 쪽을 건너뛴다.
              if (query.isPlaceholderData) return;
              setPage(typeof updater === "function" ? updater(page) : updater);
            }}
            onEdit={(row) =>
              navigate({
                pathname: `${MENTOR_APPLICATIONS_PATH}/${row.id}`,
                search: location.search,
              })
            }
            onDelete={() => {}}
          />
        </div>
      )}
    </div>
  );
}
