// W16 교사 계정 관리. 교사 콘솔 /teacher/teachers/accounts. 담임은 셸(ConsoleLayout)이 막는다.
// 계정이 있는 교사만 학교 전체 관리자 먼저, 이어서 학년과 반 순으로 보인다(교 #126). 비밀번호는 가림 표시다.
// 휴대폰 카드는 수정과 담당 변경/추가를 보이고 나머지는 더보기 메뉴에 둔다. 본인 카드는 더보기가 없다.
// PC 표에 이름 수정과 삭제 버튼을 둔다. 로그인한 본인 행은 삭제와 비활성화 버튼을 감춘다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { TEACHER_ERROR } from "@winning/shared/console/contract.js";
import { PAGE_SIZE_DEFAULT } from "@winning/shared/console/students.js";
import { accountsResponseSchema } from "@winning/shared/console/teachers/accounts.js";
import {
  type ReissueRequest,
  reissueResponseSchema,
} from "@winning/shared/console/teachers/reissue.js";
import {
  type StatusRequest,
  statusResponseSchema,
} from "@winning/shared/console/teachers/status.js";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { ApiError, api } from "@/lib/http/client";
import Chip from "@/pages/console/Chip";
import EmptyMessage from "@/pages/console/EmptyMessage";
import LoadMore from "@/pages/console/LoadMore";
import Notice from "@/pages/console/Notice";
import PageHeader from "@/pages/console/PageHeader";
import Pagination from "@/pages/console/Pagination";
import { ADMIN_ROLE_LABEL, homeroomRoleLabel } from "@/pages/console/roleLabel";
import AssignDialog from "@/pages/console/teachers/AssignDialog";
import DeleteDialog from "@/pages/console/teachers/DeleteDialog";
import EditNameDialog from "@/pages/console/teachers/EditNameDialog";
import IssueDialog from "@/pages/console/teachers/IssueDialog";
import IssuedPanel from "@/pages/console/teachers/IssuedPanel";
import MoreMenu from "@/pages/console/teachers/MoreMenu";
import {
  type AccountItem,
  classText,
  failureMessage,
  lastLoginText,
  registeredDateText,
} from "@/pages/console/teachers/roster";
import TeacherDialog from "@/pages/console/teachers/TeacherDialog";
import type { IssuedRow } from "@/pages/console/teachers/types";
import type { GradeLabeler } from "@/pages/console/types";
import {
  useConsoleMe,
  useGradeLabel,
  useIsPremium,
} from "@/pages/console/useConsoleMe";
import { CONSOLE_LIST_KEY, usePagedList } from "@/pages/console/usePagedList";
import { usePageParam } from "@/pages/console/usePageParam";

const PAGE_SIZE = PAGE_SIZE_DEFAULT;
const SELF_MESSAGE = "본인 계정은 비활성화할 수 없어요";
const FAILED_MESSAGE = "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요";

const roleLabel = (t: AccountItem, homeroomLabel: string) =>
  t.role === "school_admin" ? ADMIN_ROLE_LABEL : homeroomLabel;

/** 재발급 동작의 이름. 발송에 성공한 계정과 비밀번호를 정한 계정은 서버가 거절하므로 없다(결정 16). 발송 실패는 W16의 재발송이다. */
function reissueLabel(t: AccountItem): string | null {
  if (t.passwordSet || t.sendStatus === "sent") return null;
  return t.sendStatus === "failed" ? "재발송" : "임시 비밀번호 재발급";
}

/** 알림톡 발송 칩(사 #120). 발송 기록이 없으면 그리지 않는다. */
function SendChip({ status }: { status: AccountItem["sendStatus"] }) {
  if (status === null) return null;
  return status === "sent" ? (
    <Chip tone="Success">성공</Chip>
  ) : (
    <Chip tone="Danger">발송 실패</Chip>
  );
}

/** "2학년 3반(주) + 2학년 5반". 학교 전체 관리자는 전교다. */
function scopeText(t: AccountItem, gradeLabel: GradeLabeler): string {
  if (t.role === "school_admin") return "전체";
  return t.classes
    .map((c) => `${classText(c, gradeLabel)}${c.isPrimary ? "(주)" : ""}`)
    .join(" + ");
}

export default function TeacherAccountsPage() {
  const gradeLabel = useGradeLabel();
  const ownId = useConsoleMe().me.teacher?.id;
  const isPremium = useIsPremium();
  const homeroomLabel = homeroomRoleLabel(isPremium);
  const mobile = useIsMobile();
  const queryClient = useQueryClient();
  const [page, setPage] = usePageParam();
  const list = usePagedList<AccountItem>(
    "/api/console/teachers/accounts",
    {},
    page,
    mobile,
    accountsResponseSchema,
  );
  const [error, setError] = useState<string | null>(null);
  const [assignId, setAssignId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [reissued, setReissued] = useState<IssuedRow[] | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: CONSOLE_LIST_KEY });
    void queryClient.invalidateQueries({ queryKey: ["console", "teachers"] });
  };
  const closeAndRefresh = () => {
    setEditId(null);
    setDeleteId(null);
    refresh();
  };

  const toggleStatus = useMutation({
    mutationFn: (t: AccountItem) =>
      api
        .post("console/teachers/status", {
          json: {
            teacherId: t.id,
            status: t.status === "active" ? "inactive" : "active",
          } satisfies StatusRequest,
        })
        .json(statusResponseSchema),
    onMutate: () => setError(null),
    onSuccess: refresh,
    onError: (e) =>
      setError(
        e instanceof ApiError && e.code === TEACHER_ERROR.SELF_CHANGE
          ? SELF_MESSAGE
          : failureMessage(e, FAILED_MESSAGE),
      ),
  });

  const reissue = useMutation({
    mutationFn: (t: AccountItem) =>
      api
        .post("console/teachers/reissue", {
          json: { teacherId: t.id } satisfies ReissueRequest,
        })
        .json(reissueResponseSchema),
    onMutate: () => setError(null),
    onSuccess: ({ tempPassword }, t) => {
      const first = t.classes[0];
      setReissued([
        {
          name: t.name,
          phoneLast4: t.phoneLast4,
          grade: first ? gradeLabel(first.grade) : "",
          className: first ? `${first.name}반` : "",
          loginId: t.loginId,
          tempPassword,
        },
      ]);
      refresh();
    },
    onError: (e) => setError(failureMessage(e, FAILED_MESSAGE)),
  });

  const assignTarget = list.data?.items.find((t) => t.id === assignId);
  const editTarget = list.data?.items.find((t) => t.id === editId);
  const deleteTarget = list.data?.items.find((t) => t.id === deleteId);
  const cardButton =
    "h-11 flex-1 rounded-lg bg-surface-muted text-app-label font-semibold text-ink-strong hover:bg-surface-muted";
  const small =
    "h-8 rounded-lg bg-surface-muted px-3 text-app-label font-semibold text-ink-strong hover:bg-surface-muted";
  const statusChip = (t: AccountItem) => (
    <Chip tone={t.status === "active" ? "Info" : "Neutral"}>
      {t.status === "active" ? "활성" : "비활성"}
    </Chip>
  );

  return (
    <>
      <PageHeader
        title="선생님 계정 관리"
        subtitle={`${homeroomLabel}${isPremium ? "와" : "과"} 전체 관리자의 로그인 아이디를 발급하고 관리합니다`}
        actions={
          <Button
            type="button"
            onClick={() => setIssuing(true)}
            className="h-10 rounded-lg px-5 text-app-label font-semibold"
          >
            신규 계정 발급
          </Button>
        }
        actionsOnMobile
      />
      <div className="flex max-w-content flex-col gap-4 px-4 pb-24 md:px-8 lg:px-12">
        {error && <Notice tone="Danger">{error}</Notice>}
        {list.isError && (
          <Notice tone="Danger">
            선생님 계정 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
          </Notice>
        )}
        {list.data && (
          <section className="flex flex-col">
            <h2 className="pb-4 text-app-card-title font-bold text-ink-strong">
              {`선생님 계정 ${list.data.total}개`}
            </h2>
            {mobile ? (
              <div className="flex flex-col">
                {list.data.items.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-col gap-2 border-b border-line py-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex flex-col">
                        <span className="text-app-label font-semibold text-ink-strong">
                          {t.name}
                        </span>
                        <span className="text-app-caption text-ink-sub">
                          {roleLabel(t, homeroomLabel)}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <SendChip status={t.sendStatus} />
                        {statusChip(t)}
                      </span>
                    </div>
                    <span className="text-app-label text-ink">
                      {scopeText(t, gradeLabel)}
                    </span>
                    <span className="text-app-label text-ink">{t.loginId}</span>
                    <span className="text-app-label text-ink-sub">••••••</span>
                    <span className="text-app-label text-ink-sub">
                      {`최근 로그인 ${lastLoginText(t.lastLoginAt)}`}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        onClick={() => setEditId(t.id)}
                        className={cardButton}
                      >
                        수정
                      </Button>
                      {t.role === "homeroom" && (
                        <Button
                          type="button"
                          onClick={() => setAssignId(t.id)}
                          className={cardButton}
                        >
                          담당 변경/추가
                        </Button>
                      )}
                      {t.id !== ownId && (
                        <MoreMenu
                          items={[
                            ...(reissueLabel(t)
                              ? [
                                  {
                                    label: reissueLabel(t) as string,
                                    onSelect: () => reissue.mutate(t),
                                  },
                                ]
                              : []),
                            {
                              label:
                                t.status === "active" ? "비활성화" : "활성화",
                              onSelect: () => toggleStatus.mutate(t),
                            },
                            {
                              label: "삭제",
                              onSelect: () => setDeleteId(t.id),
                            },
                          ]}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>이름 (등록일)</TableHead>
                    <TableHead>구분</TableHead>
                    <TableHead>담당</TableHead>
                    <TableHead>아이디</TableHead>
                    <TableHead>비밀번호</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead>알림톡 발송</TableHead>
                    <TableHead className="text-right">최근 로그인</TableHead>
                    <TableHead className="w-[15.75rem]">관리</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.items.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>
                        <span className="block w-[4.625rem] truncate">
                          {t.name}
                        </span>
                        <span className="block text-app-caption text-ink-sub">
                          {registeredDateText(t.createdAt)}
                        </span>
                      </TableCell>
                      <TableCell>{roleLabel(t, homeroomLabel)}</TableCell>
                      <TableCell>{scopeText(t, gradeLabel)}</TableCell>
                      <TableCell>{t.loginId}</TableCell>
                      <TableCell className="text-ink-sub">••••••</TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {statusChip(t)}
                          {t.id !== ownId && (
                            <Button
                              type="button"
                              disabled={toggleStatus.isPending}
                              onClick={() => toggleStatus.mutate(t)}
                              className={small}
                            >
                              {t.status === "active" ? "비활성화" : "활성화"}
                            </Button>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        <SendChip status={t.sendStatus} />
                      </TableCell>
                      <TableCell className="text-right">
                        {lastLoginText(t.lastLoginAt)}
                      </TableCell>
                      <TableCell>
                        <span className="flex gap-2">
                          <Button
                            type="button"
                            onClick={() => setEditId(t.id)}
                            className={small}
                          >
                            수정
                          </Button>
                          {t.role === "homeroom" && (
                            <Button
                              type="button"
                              onClick={() => setAssignId(t.id)}
                              className={small}
                            >
                              담당 변경/추가
                            </Button>
                          )}
                          {reissueLabel(t) && (
                            <Button
                              type="button"
                              disabled={reissue.isPending}
                              onClick={() => reissue.mutate(t)}
                              className={small}
                            >
                              {reissueLabel(t)}
                            </Button>
                          )}
                          {t.id !== ownId && (
                            <Button
                              type="button"
                              onClick={() => setDeleteId(t.id)}
                              className={small}
                            >
                              삭제
                            </Button>
                          )}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {list.data.items.length === 0 && (
              <EmptyMessage body="발급된 선생님 계정이 없어요" />
            )}
            {mobile ? (
              <LoadMore
                shown={list.data.items.length}
                total={list.data.total}
                unit="건"
                onMore={list.fetchMore}
              />
            ) : (
              list.data.pageCount > 0 && (
                <Pagination
                  page={list.data.page}
                  pageCount={list.data.pageCount}
                  total={list.data.total}
                  pageSize={PAGE_SIZE}
                  onChange={setPage}
                />
              )
            )}
          </section>
        )}
      </div>
      {assignTarget && (
        <AssignDialog
          teacher={assignTarget}
          onChanged={refresh}
          onClose={() => setAssignId(null)}
        />
      )}
      {editTarget && (
        <EditNameDialog
          teacher={editTarget}
          onSaved={closeAndRefresh}
          onClose={() => setEditId(null)}
        />
      )}
      {deleteTarget && (
        <DeleteDialog
          teacher={{
            id: deleteTarget.id,
            name: deleteTarget.name,
            activeStudents: deleteTarget.classes.reduce(
              (sum, c) => sum + c.activeStudents,
              0,
            ),
          }}
          onDeleted={closeAndRefresh}
          onClose={() => setDeleteId(null)}
        />
      )}
      {issuing && (
        <IssueDialog onIssued={refresh} onClose={() => setIssuing(false)} />
      )}
      {reissued && (
        <TeacherDialog
          title="임시 비밀번호를 다시 발급했어요"
          onClose={() => setReissued(null)}
        >
          <IssuedPanel rows={reissued} onClose={() => setReissued(null)} />
        </TeacherDialog>
      )}
    </>
  );
}
