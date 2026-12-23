import { formatDate, formatDateTimeDotted } from "@winning/core/time/format.js";
import type {
  AdminListQuery,
  AdminQnaExport,
} from "@winning/shared/qna/admin.js";
import {
  KIND_LABEL,
  ORG_TYPE_LABEL,
  STATUS_LABEL,
} from "@winning/shared/qna/labels.js";
import {
  QNA_KINDS,
  type QnaKind,
  type QnaStatus,
  qnaKind,
  qnaStatus,
} from "@winning/shared/qna/posts.js";
import { Download } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import AlertRecipients from "@/pages/admin/qna/AlertRecipients";
import { fetchQnaExport, useQnaList } from "@/pages/admin/qna/api";
import { introSummary } from "@/pages/admin/qna/labels";
import { QNA_POSTS_PATH } from "@/pages/admin/qna/paths";
import AdminPagination from "@/pages/admin/shared/AdminPagination";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { toastError, toastWarning } from "@/pages/admin/shared/adminToast";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { Field, Select } from "@/pages/admin/shared/formFields";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

type ExportRow = AdminQnaExport["items"][number];

// 엑셀 칸(검토 15 N1). 가리기 전 원문과 관리자 메모는 계약에 없어 나가지 않는다.
const EXPORT_COLUMNS = [
  { key: "number", label: "번호" },
  { key: "kind", label: "유형" },
  { key: "status", label: "상태" },
  { key: "title", label: "제목" },
  { key: "body", label: "본문" },
  { key: "authorName", label: "작성자" },
  { key: "authorOrg", label: "소속" },
  { key: "orgName", label: "기관명" },
  { key: "orgType", label: "기관 유형" },
  { key: "contactName", label: "기관 담당자" },
  { key: "expectedUsers", label: "예상 이용 인원" },
  { key: "createdAt", label: "등록일" },
  { key: "answerBody", label: "답변" },
  { key: "answeredAt", label: "답변일" },
  { key: "assigneeName", label: "담당자" },
  { key: "flags", label: "표시" },
];

const STATUS_OPTIONS = Object.keys(STATUS_LABEL) as QnaStatus[];

function flagsOf(row: ExportRow): string {
  return [
    row.isSecret && "비밀",
    row.hidden && "미게시",
    row.deleted && "삭제",
    row.redacted && "가림",
  ]
    .filter(Boolean)
    .join(", ");
}

/** 날짜는 브라우저 시간대 글자로 바꿔 넣는다(time.md, 검토 10 N17). */
function exportRowOf(row: ExportRow): Record<string, unknown> {
  return {
    number: row.number,
    kind: KIND_LABEL[row.kind],
    status: STATUS_LABEL[row.status],
    title: row.title,
    body: row.body,
    authorName: row.authorName,
    authorOrg: row.authorOrg ?? "",
    orgName: row.intro?.orgName ?? "",
    orgType: row.intro ? ORG_TYPE_LABEL[row.intro.orgType] : "",
    contactName: row.intro?.contactName ?? "",
    expectedUsers: row.intro?.expectedUsers ?? "",
    createdAt: formatDateTimeDotted(row.createdAt),
    answerBody: row.answerBody ?? "",
    answeredAt: row.answeredAt ? formatDateTimeDotted(row.answeredAt) : "",
    assigneeName: row.assigneeName ?? "",
    flags: flagsOf(row),
  };
}

function Flags({
  row,
}: {
  row: { isSecret: boolean; hidden: boolean; deleted: boolean };
}) {
  return (
    <>
      {row.isSecret && (
        <span className="mr-1 text-muted-foreground">[비밀]</span>
      )}
      {row.hidden && <span className="mr-1 text-amber-700">[미게시]</span>}
      {row.deleted && <span className="mr-1 text-destructive">[삭제]</span>}
    </>
  );
}

export default function QnaPostList() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // 필터와 쪽은 주소에 둬서 상세에서 돌아와도 그대로다. 모르는 값은 버린다.
  const kind = qnaKind.safeParse(searchParams.get("kind")).data;
  const status = qnaStatus.safeParse(searchParams.get("status")).data;
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const query: AdminListQuery = { kind, status, page };
  const list = useQnaList(query);
  const { requestAccess, gate } = useSensitiveActionGate();

  if (list.error) console.error("온라인문의 목록 조회 실패", list.error);

  function updateParams(next: Record<string, string | undefined>) {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(next)) {
          if (value) params.set(key, value);
          else params.delete(key);
        }
        return params;
      },
      { replace: true },
    );
  }

  async function exportPosts() {
    try {
      const { items } = await fetchQnaExport({ kind, status });
      downloadCsv(
        `온라인문의_${formatDate(new Date())}.csv`,
        items.map(exportRowOf),
        EXPORT_COLUMNS,
      );
    } catch (error) {
      console.error("온라인문의 엑셀 실패", error);
      toastError("엑셀을 만들지 못했어요.", "잠시 후 다시 시도해 주세요.");
    }
  }

  function requestExport() {
    const total = list.data?.total ?? 0;
    if (total === 0) {
      toastWarning("내보낼 문의가 없어요.");
      return;
    }
    requestAccess({
      action: "download",
      resourceKey: "qnaPosts",
      title: "온라인문의 내려받기",
      description: `문의 ${total.toLocaleString()}건의 본문, 작성자 이름, 답변이 CSV 파일로 저장됩니다.`,
      rowCount: total,
      onGranted: exportPosts,
    });
  }

  const data = list.data;
  const totalPages = data
    ? Math.max(1, Math.ceil(data.total / data.pageSize))
    : 1;

  return (
    <div>
      {gate}

      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <h1 className="text-xl font-semibold">온라인문의 관리</h1>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="w-40">
            <Field label="유형">
              <Select
                value={kind ?? ""}
                onChange={(value) =>
                  updateParams({ kind: value, page: undefined })
                }
              >
                <option value="">전체 유형</option>
                {QNA_KINDS.map((value: QnaKind) => (
                  <option key={value} value={value}>
                    {KIND_LABEL[value]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="w-40">
            <Field label="상태">
              <Select
                value={status ?? ""}
                onChange={(value) =>
                  updateParams({ status: value, page: undefined })
                }
              >
                <option value="">전체 상태</option>
                {STATUS_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {STATUS_LABEL[value]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="ml-auto"
            onClick={requestExport}
          >
            <Download aria-hidden="true" />
            엑셀 내려받기
          </Button>
        </div>
      </div>

      <AlertRecipients />

      {list.isPending ? (
        <AdminTableSkeleton
          columns={7}
          label="온라인문의 목록을 불러오는 중입니다."
        />
      ) : list.isError ? (
        <p className="bg-white p-10 text-sm font-medium shadow-sm">
          목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
        </p>
      ) : data && data.items.length === 0 ? (
        <p className="bg-white p-10 text-sm font-medium shadow-sm">
          문의가 없어요.
        </p>
      ) : (
        <div className="bg-white shadow-sm">
          <AdminTableFrame label="온라인문의 목록">
            <TableHeader>
              <TableRow>
                <TableHead>번호</TableHead>
                <TableHead>유형</TableHead>
                <TableHead>제목</TableHead>
                <TableHead>작성자</TableHead>
                <TableHead>등록일</TableHead>
                <TableHead>상태</TableHead>
                <TableHead>담당자</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.number}</TableCell>
                  <TableCell>{KIND_LABEL[row.kind]}</TableCell>
                  <TableCell className="max-w-120 whitespace-normal">
                    <Link
                      to={{
                        pathname: `${QNA_POSTS_PATH}/${row.id}`,
                        search: location.search,
                      }}
                      className="font-medium hover:underline"
                    >
                      <Flags row={row} />
                      {row.title}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {row.authorName}
                    {row.intro && (
                      <span className="ml-1 text-muted-foreground">
                        {introSummary(row.intro)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(row.createdAt)}</TableCell>
                  <TableCell>{STATUS_LABEL[row.status]}</TableCell>
                  <TableCell>{row.assigneeName ?? "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTableFrame>
          <div className="pb-5">
            <AdminPagination
              page={page}
              totalPages={totalPages}
              onPageChange={(next) =>
                updateParams({ page: next > 1 ? String(next) : undefined })
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
