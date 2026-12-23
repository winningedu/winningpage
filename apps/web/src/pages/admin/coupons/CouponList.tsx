import { ymdIn } from "@winning/core/time/day.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import { History, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  type CouponRow,
  mappedErrorText,
  useCouponList,
  useEndCoupon,
  useLoadErrorToast,
} from "@/pages/admin/coupons/api";
import CreateCouponMenu from "@/pages/admin/coupons/CreateCouponMenu";
import {
  ALL_TAB_LABEL,
  benefitText,
  COPY_ACTION_LABEL,
  COUPON_STATUS_LABEL,
  EDIT_ACTION_LABEL,
  END_ACTION_LABEL,
  END_CONFIRM_DESCRIPTION,
  END_ERROR_TEXT,
  FIELD_LABEL,
  GRANT_TYPE_LABEL,
  GRANTS_ACTION_LABEL,
  HISTORY_ACTION_LABEL,
  LIST_TABS,
  periodLines,
  recipientText,
  registeredDateText,
  SEARCH_BUTTON_TEXT,
  SEARCH_INPUT_TEXT,
  TITLE,
  usageText,
} from "@/pages/admin/coupons/copy";
import { isAutoIssued } from "@/pages/admin/coupons/form";
import {
  autoEditPath,
  COPY_SOURCE_PARAM,
  COUPONS_PATH,
  codeEditPath,
  designatedEditPath,
  openInNewWindow,
} from "@/pages/admin/coupons/paths";
import { couponStatus } from "@/pages/admin/coupons/status";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

type ListTab = (typeof LIST_TABS)[number];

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
  // view 권한이면 등록과 수정 버튼을 그리지 않는다.
  const canEdit = useCanEditSection();
  const query = useCouponList();
  useLoadErrorToast(query.error);
  const [tab, setTab] = useState<ListTab>("all");
  // 입력 중인 말과 검색 버튼을 눌러 적용한 말을 나눈다(CPN-01#3.2).
  const [searchText, setSearchText] = useState("");
  const [keyword, setKeyword] = useState("");
  const endCoupon = useEndCoupon();

  // 코드 발행(CPN-05#1), 자동발급, 지정 발행 쿠폰은 새 창의 수정 화면(CPN-04#1, #2)에서
  // 고친다. 나머지는 화면이 아직 없어 지금의 폼에서 고친다.
  function openEdit(row: CouponRow) {
    if (row.code_shape) openInNewWindow(codeEditPath(row.id));
    else if (isAutoIssued(row)) openInNewWindow(autoEditPath(row.id));
    else if (row.grant_type === "granted" && !row.code)
      openInNewWindow(designatedEditPath(row.id));
    else navigate(`${COUPONS_PATH}/${row.id}/edit`);
  }

  // 되돌릴 수 없어 확인 창을 거친다(CPN-01#14).
  async function handleEnd(row: CouponRow) {
    const confirmed = await confirmAdmin({
      title: `"${row.title}" 쿠폰을 종료할까요?`,
      description: END_CONFIRM_DESCRIPTION,
      confirmLabel: END_ACTION_LABEL,
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await endCoupon.mutateAsync(row.id);
    } catch (error) {
      console.error(error);
      toastError("수정 실패", mappedErrorText(error, END_ERROR_TEXT));
      return;
    }
    toastSuccess("저장 완료");
  }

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
  // 목록의 대기, 진행 중, 종료는 보는 관리자의 시간대 오늘로 가른다(CPN-01#8.6).
  const today = ymdIn(new Date(), browserTimeZone());
  const inTab = (row: CouponRow, target: ListTab) =>
    target === "all" || couponStatus(row, today) === target;
  const shown = coupons.filter(
    (row) => inTab(row, tab) && row.title.includes(keyword),
  );

  return (
    <>
      <AdminPageHeader title={TITLE} />
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <Tabs value={tab} onValueChange={(value) => setTab(value as ListTab)}>
          <TabsList variant="line">
            {LIST_TABS.map((target) => (
              <TabsTrigger key={target} value={target}>
                {target === "all" ? ALL_TAB_LABEL : COUPON_STATUS_LABEL[target]}
                ({coupons.filter((row) => inTab(row, target)).length})
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {/* 명세 CPN-01#1: 상태 탭 아래 한 줄에 검색칸, 검색 버튼, 쿠폰 등록 버튼을 둔다. */}
        <div
          data-slot="coupon-toolbar"
          className="mt-4 flex flex-wrap items-center justify-end gap-2"
        >
          <form
            className="flex w-full items-center gap-2 sm:w-auto"
            onSubmit={(event) => {
              event.preventDefault();
              setKeyword(searchText.trim());
            }}
          >
            <Input
              type="search"
              aria-label={SEARCH_INPUT_TEXT}
              placeholder={SEARCH_INPUT_TEXT}
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              className="h-9 min-w-0 flex-1 sm:w-60 sm:flex-none"
            />
            <Button type="submit" variant="outline" size="lg">
              {SEARCH_BUTTON_TEXT}
            </Button>
          </form>
          {canEdit && <CreateCouponMenu />}
        </div>
      </div>

      {loading ? (
        <AdminTableSkeleton
          columns={LIST_COLUMN_COUNT}
          label="쿠폰 목록을 불러오는 중입니다."
        />
      ) : (
        <div className="bg-white p-6 shadow-sm">
          <div className="mb-4 text-sm font-medium text-muted-foreground">
            전체 <span className="text-primary">{shown.length}</span>건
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
              {shown.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={LIST_COLUMN_COUNT}
                    className="py-12 text-center text-muted-foreground whitespace-normal"
                  >
                    등록된 데이터가 없습니다.
                  </TableCell>
                </TableRow>
              ) : (
                shown.map((row) => {
                  const used = redemptionStats.byCoupon[row.id] || {
                    active: 0,
                    total: 0,
                  };

                  const status = couponStatus(row, today);
                  const ended = status === "ended";
                  const usage =
                    status === "draft"
                      ? usageText(0, row.max_redemptions)
                      : usageText(
                          used.active,
                          row.max_redemptions,
                          redemptionStats.truncated,
                        );

                  return (
                    <TableRow
                      key={row.id}
                      className={`group border-gray-100 hover:bg-muted ${
                        ended ? "bg-muted text-muted-foreground" : ""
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

                      {/* 발행대상(CPN-01#7): 받는 고객. 코드 발행 쿠폰이 보일 값은 정해지지 않아(CPN-Q6)
                          발급 방식, 소속, 가입 시 자동 발급을 전과 같이 보인다. */}
                      <TableCell className="px-3 py-3 whitespace-normal">
                        {row.code ? (
                          <>
                            <div>
                              {GRANT_TYPE_LABEL[row.grant_type] ??
                                row.grant_type}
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
                          </>
                        ) : (
                          recipientText(row, tenantNames)
                        )}
                      </TableCell>

                      <TableCell className="px-3 py-3 whitespace-normal">
                        {COUPON_STATUS_LABEL[status]}
                      </TableCell>

                      {/* 사용/발행(CPN-01#9): 무효화하지 않은 사용 수 / 총 발행 수량. 임시저장 쿠폰은 발행 전이라 0회다.
                          사용 통계가 잘렸으면 + 를 붙인다. */}
                      <TableCell className="px-3 py-3 whitespace-nowrap tabular-nums">
                        {/* 무작위 코드 쿠폰은 이 칸을 누르면 쿠폰 사용내역 창에서 만든 코드를 본다(CPN-05#4). */}
                        {row.code_shape === "random" ? (
                          <Button
                            type="button"
                            variant="link"
                            className="h-6 p-0 tabular-nums"
                            onClick={() =>
                              openInNewWindow(
                                `${COUPONS_PATH}/${row.id}/history`,
                              )
                            }
                          >
                            {usage}
                          </Button>
                        ) : (
                          usage
                        )}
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
                          ended
                            ? "bg-muted"
                            : "bg-background group-hover:bg-muted"
                        }`}
                      >
                        <div className="flex justify-center gap-3">
                          {/* 상태마다 보이는 버튼이 다르다(CPN-01#12). 삭제는 어느 상태에도 없다(#16).
                              임시저장 쿠폰의 종료 뜻은 정해지지 않아(CPN-Q13) 서버가 거절한 사유를 그대로 알린다. */}
                          {canEdit && status === "draft" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEdit(row)}
                            >
                              {EDIT_ACTION_LABEL}
                            </Button>
                          )}

                          {canEdit && !ended && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleEnd(row)}
                            >
                              {END_ACTION_LABEL}
                            </Button>
                          )}

                          {canEdit && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                navigate(
                                  `${COUPONS_PATH}/new?${COPY_SOURCE_PARAM}=${row.id}`,
                                )
                              }
                            >
                              {COPY_ACTION_LABEL}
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
                          {/* 임시저장 쿠폰은 발급할 수 없다(CPN-01#12). */}
                          {status !== "draft" &&
                            ((row.grant_type === "granted" &&
                              row.target_type === null) ||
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
