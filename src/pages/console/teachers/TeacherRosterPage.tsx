// W14 교사 정보 입력관리. 교사 콘솔 /teacher/teachers. 담임은 셸(ConsoleLayout)이 막는다.
// 담당 학급마다 한 줄이고 같은 선생님은 같은 아이디로 나온다(교 #222). 휴대폰(768 미만)도 PC와 같은 동작을 카드에 둔다.
// 로그인한 본인 행은 삭제 버튼을 감추고, 선생님 삭제하기 창에서도 뺀다. 선생님이 없으면 선생님 삭제하기는 꺼진다.

import { useQueryClient } from "@tanstack/react-query";
import { PAGE_SIZE_DEFAULT } from "@winning/shared/console/students.js";
import { listResponseSchema } from "@winning/shared/console/teachers/list.js";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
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
import { cn } from "@/lib/utils";
import Chip from "@/pages/console/Chip";
import EmptyMessage from "@/pages/console/EmptyMessage";
import FilterSelect from "@/pages/console/FilterSelect";
import LoadMore from "@/pages/console/LoadMore";
import { CONSOLE_BASE } from "@/pages/console/menu";
import Notice from "@/pages/console/Notice";
import PageHeader from "@/pages/console/PageHeader";
import Pagination from "@/pages/console/Pagination";
import BulkDeleteDialog from "@/pages/console/teachers/BulkDeleteDialog";
import ConnectPreviewPanel from "@/pages/console/teachers/ConnectPreviewPanel";
import DeleteClassDialog from "@/pages/console/teachers/DeleteClassDialog";
import DeleteDialog from "@/pages/console/teachers/DeleteDialog";
import EditNameDialog from "@/pages/console/teachers/EditNameDialog";
import IssueDialog from "@/pages/console/teachers/IssueDialog";
import RegisterChoiceDialog from "@/pages/console/teachers/RegisterChoiceDialog";
import RegisterDialog from "@/pages/console/teachers/RegisterDialog";
import {
  classText,
  gradeGroupLabel,
  type RosterRow,
  type TeacherSummary,
} from "@/pages/console/teachers/roster";
import { gradesOf, useClasses } from "@/pages/console/useClasses";
import { useConsoleMe, useGradeLabel } from "@/pages/console/useConsoleMe";
import { useGroupOptions } from "@/pages/console/useGroups";
import { CONSOLE_LIST_KEY, usePagedList } from "@/pages/console/usePagedList";
import { usePageParam } from "@/pages/console/usePageParam";

type DialogState =
  | { kind: "choice" }
  | { kind: "register" }
  | { kind: "bulk" }
  | { kind: "edit" | "delete"; teacherId: string }
  | { kind: "deleteClass"; row: RosterRow }
  | { kind: "issue"; teacherId?: string };

interface RowActionsProps {
  row: RosterRow;
  ownId: string | undefined;
  className: string;
  onOpen: (dialog: DialogState) => void;
}

const PAGE_SIZE = PAGE_SIZE_DEFAULT;
const ALL = { value: "", label: "전체" };

function LoginCell({
  row,
  onIssue,
}: {
  row: RosterRow;
  onIssue: (teacherId: string) => void;
}) {
  if (!row.teacher) return <span className="text-ink-sub">-</span>;
  if (row.accountStatus === "unissued") {
    const teacherId = row.teacher.id;
    return (
      <span className="flex items-center gap-2">
        <span className="text-ink-sub">미발급</span>
        <Button
          type="button"
          onClick={() => onIssue(teacherId)}
          className="h-8 rounded-lg bg-surface-muted px-3 text-app-label font-semibold text-ink-strong hover:bg-surface-muted"
        >
          발급
        </Button>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span>{row.loginId}</span>
      <Chip tone={row.accountStatus === "active" ? "Info" : "Neutral"}>
        {row.accountStatus === "active" ? "활성" : "비활성"}
      </Chip>
      {row.classCount > 1 && (
        <span className="text-app-caption text-ink-sub">{`공통, ${row.classCount}개 반`}</span>
      )}
    </span>
  );
}

/** 선생님이 없고 재학생도 없는 반. 이 행만 반 삭제(W14f)를 둔다. */
const emptyClass = (row: RosterRow) =>
  !row.teacher && row.classId !== null && row.activeStudents === 0;

/** 행의 수정, 삭제 버튼. PC 표와 휴대폰 카드가 같은 규칙을 쓴다. 본인 행은 삭제가 없다. */
function RowActions({ row, ownId, className, onOpen }: RowActionsProps) {
  if (!row.teacher) {
    return emptyClass(row) ? (
      <Button
        type="button"
        onClick={() => onOpen({ kind: "deleteClass", row })}
        className={className}
      >
        삭제
      </Button>
    ) : null;
  }
  const teacherId = row.teacher.id;
  return (
    <>
      <Button
        type="button"
        onClick={() => onOpen({ kind: "edit", teacherId })}
        className={className}
      >
        수정
      </Button>
      {teacherId !== ownId && (
        <Button
          type="button"
          onClick={() => onOpen({ kind: "delete", teacherId })}
          className={className}
        >
          삭제
        </Button>
      )}
    </>
  );
}

export default function TeacherRosterPage() {
  const gradeLabel = useGradeLabel();
  const ownId = useConsoleMe().me.teacher?.id;
  // 학급이 없는 담임 줄은 "-", 학년 없는 학급은 다학년이다.
  const gradeCell = (item: RosterRow) =>
    item.classId === null
      ? "-"
      : gradeGroupLabel(item.grade, item.groupName, gradeLabel);
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = usePageParam();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = {
    grade: searchParams.get("grade") ?? "",
    groupId: searchParams.get("groupId") ?? "",
  };
  const classes = useClasses();
  const groups = useGroupOptions(
    classes.data ?? [],
    filters.grade,
    filters.groupId,
  );
  const list = usePagedList<RosterRow, { teachers: TeacherSummary[] }>(
    "/api/console/teachers/list",
    filters,
    page,
    mobile,
    listResponseSchema,
  );
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const setFilter = (patch: Partial<typeof filters>) =>
    setSearchParams(
      Object.fromEntries(
        Object.entries({ ...filters, ...patch }).filter(([, v]) => v),
      ),
    );
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: CONSOLE_LIST_KEY });
    void queryClient.invalidateQueries({ queryKey: ["console", "teachers"] });
    void queryClient.invalidateQueries({ queryKey: ["console", "classes"] });
  };
  const closeAndRefresh = () => {
    setDialog(null);
    refresh();
  };
  const openIssue = (teacherId: string) =>
    setDialog({ kind: "issue", teacherId });
  const teachers = list.data?.teachers ?? [];
  const target =
    dialog && "teacherId" in dialog && dialog.teacherId
      ? teachers.find((t) => t.id === dialog.teacherId)
      : undefined;
  const grayButton =
    "h-10 rounded-lg bg-surface-muted px-4 text-app-label font-semibold text-ink-strong hover:bg-surface-muted";
  const smallButton =
    "h-8 rounded-lg bg-surface-muted px-3 text-app-label font-semibold text-ink-strong hover:bg-surface-muted";

  return (
    <>
      <PageHeader
        title="선생님 정보 입력관리"
        subtitle="선생님 이름, 학년, 반을 등록해 학생 가입 때 반 매칭에 사용합니다"
      />
      <div className="flex max-w-content flex-col px-4 pb-24 md:px-8 lg:px-12">
        <div className="flex flex-wrap items-center gap-2.5 pb-6">
          {classes.data && (
            <>
              <FilterSelect
                label="학년"
                value={filters.grade}
                options={[
                  ALL,
                  ...gradesOf(classes.data).map((g) => ({
                    value: g,
                    label: gradeLabel(g),
                  })),
                ]}
                onChange={(grade) => setFilter({ grade, groupId: "" })}
              />
              <FilterSelect
                label="그룹"
                value={filters.groupId}
                options={[
                  ALL,
                  ...groups.map((g) => ({
                    value: g.id,
                    label: g.name,
                  })),
                ]}
                onChange={(groupId) => setFilter({ groupId })}
              />
            </>
          )}
          <div className="flex flex-wrap gap-2 md:ml-auto">
            <Button
              type="button"
              aria-pressed={previewOpen}
              onClick={() => setPreviewOpen((open) => !open)}
              className={grayButton}
            >
              학생 가입 연결 미리보기
            </Button>
            <Button
              type="button"
              disabled={teachers.length === 0}
              onClick={() => setDialog({ kind: "bulk" })}
              className={cn(grayButton, "disabled:opacity-40")}
            >
              선생님 삭제하기
            </Button>
            <Button
              type="button"
              onClick={() => setDialog({ kind: "choice" })}
              className="h-10 rounded-lg px-4 text-app-label font-semibold"
            >
              계정 생성하기
            </Button>
          </div>
        </div>
        {previewOpen && <ConnectPreviewPanel />}
        {list.isError && (
          <Notice tone="Danger">
            선생님 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
          </Notice>
        )}
        {list.data && (
          <section className="flex flex-col">
            <h2 className="pb-4 text-app-card-title font-bold text-ink-strong">
              {`총 ${list.data.total}개 반`}
            </h2>
            {mobile ? (
              <div className="flex flex-col">
                {list.data.items.map((item) => (
                  <div
                    key={item.classId ?? item.teacher?.id}
                    className="flex flex-col gap-2 border-b border-line py-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-app-label font-semibold text-ink-strong">
                        {item.teacher?.name ?? "(미등록)"}
                      </span>
                      <LoginCell row={item} onIssue={openIssue} />
                    </div>
                    <span className="text-app-caption text-ink-sub">
                      {`${gradeCell(item)} ${item.className ? `${item.className}반` : ""}`}
                    </span>
                    {(item.teacher || emptyClass(item)) && (
                      <div className="flex gap-2">
                        <RowActions
                          row={item}
                          ownId={ownId}
                          className="h-11 flex-1 rounded-lg bg-surface-muted text-app-label font-semibold text-ink-strong hover:bg-surface-muted"
                          onOpen={setDialog}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>학년</TableHead>
                    <TableHead>반</TableHead>
                    <TableHead>이름</TableHead>
                    <TableHead className="text-right">재학생 수</TableHead>
                    <TableHead>로그인 계정</TableHead>
                    <TableHead className="text-right">수정/삭제</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.items.map((item) => (
                    <TableRow key={item.classId ?? item.teacher?.id}>
                      <TableCell>{gradeCell(item)}</TableCell>
                      <TableCell>
                        {item.className ? `${item.className}반` : "-"}
                      </TableCell>
                      <TableCell>
                        {item.teacher ? (
                          item.teacher.name
                        ) : (
                          <span className="text-ink-sub">(미등록)</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.classId ? item.activeStudents : "-"}
                      </TableCell>
                      <TableCell>
                        <LoginCell row={item} onIssue={openIssue} />
                      </TableCell>
                      <TableCell>
                        <span className="flex justify-end gap-2">
                          <RowActions
                            row={item}
                            ownId={ownId}
                            className={smallButton}
                            onOpen={setDialog}
                          />
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {list.data.items.length === 0 && (
              <EmptyMessage body="등록된 선생님이 없어요" />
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
      {dialog?.kind === "choice" && (
        <RegisterChoiceDialog
          onBulk={() => navigate(`${CONSOLE_BASE}/teachers/excel`)}
          onSingle={() => setDialog({ kind: "register" })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "register" && (
        <RegisterDialog
          existing={teachers}
          onDone={refresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "edit" && target && (
        <EditNameDialog
          teacher={target}
          onSaved={closeAndRefresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "delete" && target && (
        <DeleteDialog
          teacher={target}
          onDeleted={closeAndRefresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "deleteClass" && dialog.row.classId && (
        <DeleteClassDialog
          classId={dialog.row.classId}
          label={classText(
            {
              grade: dialog.row.grade,
              groupName: dialog.row.groupName,
              name: dialog.row.className ?? "",
            },
            gradeLabel,
          )}
          onDeleted={closeAndRefresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "bulk" && (
        <BulkDeleteDialog
          teachers={teachers}
          ownId={ownId}
          onDeleted={closeAndRefresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "issue" && (
        <IssueDialog
          {...(dialog.teacherId ? { teacherId: dialog.teacherId } : {})}
          onIssued={refresh}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
