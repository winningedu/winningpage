import { useQueryClient } from "@tanstack/react-query";
import { Edit3, History, Plus, RefreshCw, Users } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import {
  type CouponRow,
  couponKeys,
  useCouponList,
  useLoadErrorToast,
} from "./api";
import {
  benefitText,
  boolText,
  FIELD_LABEL,
  GRANT_TYPE_LABEL,
  GRANTS_ACTION_LABEL,
  HISTORY_ACTION_LABEL,
  nullableText,
  periodLines,
  registeredDateText,
  TITLE,
} from "./copy";
import { COUPONS_PATH } from "./paths";

// 명세 CPN-01#5 의 칸 순서. 관리하기 칸은 고정 칸이라 따로 그린다.
const LIST_COLUMNS = [
  "쿠폰명/혜택",
  "발행대상",
  "상태",
  "사용/발행",
  "사용기간",
  "등록일자",
] as const;
const MANAGE_COLUMN = "관리하기";
// 스켈레톤과 빈 행의 열 수.
const LIST_COLUMN_COUNT = LIST_COLUMNS.length + 1;

export default function CouponList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // view 권한이면 등록과 수정 버튼을 그리지 않는다.
  const canEdit = useCanEditSection();
  const query = useCouponList();
  useLoadErrorToast(query.error);

  const coupons: CouponRow[] = query.data?.items ?? [];
  // 부가 조회가 실패(null)해도 목록은 살리고 그 부분만 비운다.
  const redemptionStats = query.data?.redemptionStats ?? {
    byCoupon: {},
    truncated: false,
  };
  const tenantNames = useMemo(
    () =>
      new Map((query.data?.tenants ?? []).map((t) => [t.id, t.name] as const)),
    [query.data],
  );
  const grantedCouponIds = useMemo(
    () => new Set(query.data?.grantedCouponIds ?? []),
    [query.data],
  );
  // 응답이 없는 동안만 스켈레톤이다. 창 포커스 재조회는 행을 그대로 둔다.
  const loading = query.isPending;

  return (
    <>
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <Button
            type="button"
            onClick={() =>
              queryClient.resetQueries({ queryKey: couponKeys.list() })
            }
            variant="outline"
            size="lg"
          >
            <RefreshCw size={14} />
            초기화
          </Button>
        </div>

        <div className="mt-4 flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold">{TITLE}</h1>

          {canEdit && (
            <Button
              type="button"
              onClick={() => navigate(`${COUPONS_PATH}/new`)}
              size="lg"
              className="font-semibold"
            >
              <Plus size={14} />
              등록
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <AdminTableSkeleton
          columns={LIST_COLUMN_COUNT}
          label="쿠폰 목록을 불러오는 중입니다."
        />
      ) : (
        <div className="bg-white p-6 shadow-sm">
          <div className="mb-4 text-sm font-bold text-gray-500">
            전체 <span className="text-blue-600">{coupons.length}</span>건
          </div>

          <AdminTableFrame label="쿠폰 목록" className="min-w-240">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {LIST_COLUMNS.map((name) => (
                  <TableHead
                    scope="col"
                    key={name}
                    className="px-3 py-3 text-left font-semibold whitespace-normal"
                  >
                    {name}
                  </TableHead>
                ))}
                {/* 관리하기 칸을 sticky 로 고정한다. 좁은 화면에서 표가 가로로 넘쳐도
                    발급, 이력 진입점이 기본 화면에 보이게 한다. */}
                <TableHead
                  scope="col"
                  className="sticky right-0 w-28 bg-background px-3 py-3 text-center font-semibold whitespace-normal"
                >
                  {MANAGE_COLUMN}
                </TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {coupons.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={LIST_COLUMN_COUNT}
                    className="py-12 text-center text-muted-foreground whitespace-normal"
                  >
                    등록된 데이터가 없습니다.
                  </TableCell>
                </TableRow>
              ) : (
                coupons.map((row) => {
                  const used = redemptionStats.byCoupon[row.id] || {
                    active: 0,
                    total: 0,
                  };

                  return (
                    <TableRow
                      key={row.id}
                      className={`group border-gray-100 hover:bg-muted ${
                        row.is_active ? "" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {/* 쿠폰명/혜택: 쿠폰명 아래에 할인 금액과 최소 결제 금액을 붙여
                          금액을 이름만 보고 오해하지 않게 한다. */}
                      <TableCell className="px-3 py-3 whitespace-normal">
                        <div className="font-semibold">{row.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {benefitText(row)}
                        </div>
                        {row.code && (
                          <div className="font-mono text-xs text-muted-foreground">
                            {row.code}
                          </div>
                        )}
                      </TableCell>

                      {/* 발행대상: 배포 방식(GRANT_TYPE_LABEL)과 소속, 가입 시 자동 발급 여부. */}
                      <TableCell className="px-3 py-3 whitespace-normal">
                        <div>
                          {GRANT_TYPE_LABEL[row.grant_type] ?? row.grant_type}
                        </div>
                        {row.tenant_id && (
                          <div className="text-xs text-muted-foreground">
                            {tenantNames.get(row.tenant_id)}
                          </div>
                        )}
                        {row.grant_on_signup && (
                          <div className="text-xs text-muted-foreground">
                            {FIELD_LABEL.grant_on_signup}
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="px-3 py-3 whitespace-normal">
                        {boolText(row.is_active)}
                      </TableCell>

                      {/* 사용/발행: 무효화하지 않은 사용 수 / 총 발행 수량. 사용 통계가 잘렸으면 + 를 붙인다. */}
                      <TableCell className="px-3 py-3 whitespace-nowrap tabular-nums">
                        {used.active}
                        {redemptionStats.truncated && "+"} /{" "}
                        {nullableText(row.max_redemptions)}
                      </TableCell>

                      <TableCell className="px-3 py-3 whitespace-nowrap tabular-nums">
                        {row.valid_from === null && row.valid_until === null
                          ? "-"
                          : periodLines(row).map((line) => (
                              <div key={line}>{line}</div>
                            ))}
                      </TableCell>

                      <TableCell className="px-3 py-3 whitespace-nowrap tabular-nums">
                        {row.created_at
                          ? registeredDateText(row.created_at)
                          : "-"}
                      </TableCell>

                      <TableCell
                        className={`sticky right-0 px-3 py-3 whitespace-normal ${
                          row.is_active
                            ? "bg-background group-hover:bg-muted"
                            : "bg-muted"
                        }`}
                      >
                        <div className="flex justify-center gap-3">
                          {/* 수정 아이콘은 AdminTable(:4674)의 기존 액션과
                                  같은 아이콘, 같은 무라벨 규범을 그대로 따른다. */}
                          {canEdit && (
                            <Button
                              aria-label="수정"
                              type="button"
                              onClick={() =>
                                navigate(`${COUPONS_PATH}/${row.id}/edit`)
                              }
                              variant="ghost"
                              size="icon"
                              className="text-muted-foreground"
                            >
                              <Edit3 size={17} />
                            </Button>
                          )}

                          <Button
                            type="button"
                            onClick={() =>
                              navigate(`${COUPONS_PATH}/${row.id}/history`)
                            }
                            aria-label={HISTORY_ACTION_LABEL ?? undefined}
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground"
                          >
                            <History size={17} />
                          </Button>

                          {/* 발급 관리는 발급형이거나(신규 발급 가능), 과거에
                                  조건형으로 전환된 뒤에도 살아있는(회수 안 된)
                                  발급 이력이 남아 있으면 보여준다, 전환된 쿠폰의
                                  이력 접근을 끊지 않는다(요구사항 ⑥). 둘 다
                                  아니면 "눌렀는데 아무도 없는" 빈 화면이거나,
                                  발급 시 WC004 로만 실패하는 버튼이 된다, 아예
                                  그리지 않는다. */}
                          {(row.grant_type === "granted" ||
                            grantedCouponIds.has(row.id)) && (
                            <Button
                              type="button"
                              onClick={() =>
                                navigate(`${COUPONS_PATH}/${row.id}/grants`)
                              }
                              aria-label={GRANTS_ACTION_LABEL ?? undefined}
                              variant="ghost"
                              size="icon"
                              className="text-muted-foreground"
                            >
                              <Users size={17} />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </AdminTableFrame>
        </div>
      )}
    </>
  );
}
