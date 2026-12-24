// W13 승인 대기 탭. 표(768 이상)로 요청 목록을 보인다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { numberTakenSchema } from "@winning/shared/console/contract.js";
import {
  type decideRequestSchema,
  decideResponseSchema,
} from "@winning/shared/console/enrollment-requests/decide.js";
import {
  type PendingRequest,
  requestsResponseSchema,
} from "@winning/shared/console/enrollment-requests.js";
import { useState } from "react";
import type { z } from "zod";
import Pager from "@/components/Pager";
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
import { cn } from "@/lib/utils";
import Chip from "@/pages/console/Chip";
import { PENDING_COUNT_KEY } from "@/pages/console/ConsoleLayout";
import EmptyMessage from "@/pages/console/EmptyMessage";
import LoadMore from "@/pages/console/LoadMore";
import NameCell from "@/pages/console/NameCell";
import Notice from "@/pages/console/Notice";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";
import { slotLabel } from "@/pages/console/slotLabel";
import RejectDialog from "@/pages/console/student-history/RejectDialog";
import { useToast } from "@/pages/console/Toast";
import type { GradeLabeler } from "@/pages/console/types";
import { useGradeLabel } from "@/pages/console/useConsoleMe";
import { CONSOLE_LIST_KEY, usePagedList } from "@/pages/console/usePagedList";
import { usePageParam } from "@/pages/console/usePageParam";

const CONFLICT_MESSAGE = "다른 분이 먼저 바꿨어요. 새로 고침해 주세요";

// 서버가 problem 으로 답한 실패는 그 문구를, 응답이 없거나 problem 이 아니면 저장 실패 문구를 보인다.
const failureMessage = (error: unknown) =>
  error instanceof ApiError && error.problem
    ? error.detail
    : SAVE_FAILED_MESSAGE;

const isConflict = (error: unknown) =>
  error instanceof ApiError &&
  (error.code === "VERSION_CONFLICT" || error.code === "REQUEST_NOT_FOUND");

// 서버가 번호를 쓰는 학생(occupant)을 실어 보낸다. 가린 이름 여부는 서버가 정한다.
function numberTakenMessage(
  error: ApiError,
  studentName: string,
  gradeLabel: GradeLabeler,
): string {
  const taken = numberTakenSchema.safeParse(error.problem);
  if (!taken.success) return failureMessage(error);
  const { occupant } = taken.data;
  const place = `${gradeLabel(occupant.grade)} ${occupant.className}반 ${occupant.number}번`;
  const holder = occupant.displayName ? `, ${occupant.displayName}` : "";
  return `이미 사용 중인 번호예요(${place}${holder}). ${studentName} 학생이 요청한 번호라 승인할 수 없어요. 거절 사유에 비어 있는 번호를 적어 다시 요청하게 해 주세요`;
}

export default function PendingRequestsTab() {
  const gradeLabel = useGradeLabel();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PendingRequest | null>(null);
  const mobile = useIsMobile();
  const [page, setPage] = usePageParam();
  const list = usePagedList<PendingRequest>(
    "/api/console/enrollment-requests",
    {},
    page,
    mobile,
    requestsResponseSchema,
  );

  const decide = useMutation({
    mutationFn: (json: z.input<typeof decideRequestSchema>) =>
      api
        .post("console/enrollment-requests/decide", { json })
        .json(decideResponseSchema),
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: CONSOLE_LIST_KEY }),
      queryClient.invalidateQueries({ queryKey: PENDING_COUNT_KEY }),
    ]);

  const approve = async (item: PendingRequest) => {
    setBusyId(item.changeId);
    setNotice(null);
    try {
      const { studentName } = await decide.mutateAsync({
        changeId: item.changeId,
        approve: true,
      });
      toast.show({
        tone: "Success",
        message: `${studentName} 학생의 변경을 승인했어요`,
      });
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === "NUMBER_TAKEN") {
        setNotice(numberTakenMessage(error, item.studentName, gradeLabel));
      } else if (isConflict(error)) {
        setNotice(CONFLICT_MESSAGE);
        await refresh();
      } else {
        setNotice(failureMessage(error));
      }
    }
    setBusyId(null);
  };

  // 거절 확정. 처리됐거나 이미 바뀐 신청이면 창을 닫고, 사유 문제와 그 밖의 오류는 창에 남긴다.
  const reject = async (
    item: PendingRequest,
    reason: string,
  ): Promise<"blank" | string | null> => {
    setNotice(null);
    try {
      const { studentName } = await decide.mutateAsync({
        changeId: item.changeId,
        approve: false,
        rejectReason: reason,
      });
      toast.show({
        tone: "Success",
        message: `${studentName} 학생의 변경을 거절했어요`,
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === "REJECT_REASON_REQUIRED"
      ) {
        return "blank";
      }
      if (!isConflict(error)) return failureMessage(error);
      setNotice(CONFLICT_MESSAGE);
    }
    setRejecting(null);
    await refresh();
    return null;
  };

  const actions = (item: PendingRequest, size: string) => (
    <>
      <Button
        type="button"
        disabled={busyId !== null || decide.isPending}
        onClick={() => void approve(item)}
        className={cn(size, "rounded-lg px-3 text-sm font-medium")}
      >
        승인
      </Button>
      <Button
        type="button"
        disabled={busyId !== null || decide.isPending}
        onClick={() => setRejecting(item)}
        className={cn(
          size,
          "rounded-lg bg-surface-muted px-4 text-app-label font-semibold text-ink-strong hover:bg-surface-muted",
        )}
      >
        거절
      </Button>
    </>
  );

  if (list.isError)
    return (
      <Notice tone="Danger">
        신청 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
      </Notice>
    );
  if (!list.data) return null;
  // 휴대폰에서 쪽을 이어 붙이는 사이 행이 밀리면 같은 신청이 두 번 온다.
  const items = [
    ...new Map(list.data.items.map((item) => [item.changeId, item])).values(),
  ];
  return (
    <section className="flex flex-col gap-4">
      {notice && <Notice tone="Danger">{notice}</Notice>}
      <h2 className="pt-5 pb-4 text-app-card-title font-bold text-ink-strong">
        {`승인 대기 ${list.data.total}건`}
      </h2>
      <div
        aria-busy={list.isPlaceholderData}
        className={cn(list.isPlaceholderData && "opacity-60")}
      >
        {mobile ? (
          <div className="flex flex-col">
            {items.map((item) => (
              <div
                key={item.changeId}
                className="flex flex-col gap-3 border-b border-line pt-4 pb-4"
              >
                <NameCell name={item.studentName} />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-app-caption text-ink-sub">
                    기존 학년/반/번호
                  </span>
                  <span className="text-app-label font-semibold text-ink">
                    {slotLabel(item.from, gradeLabel)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-app-caption text-ink-sub">
                    요청한 학년/반/번호
                  </span>
                  <span className="flex items-center gap-2 text-app-label font-semibold text-ink">
                    {slotLabel(item.to, gradeLabel)}
                    <Chip tone="Neutral">신청 중</Chip>
                  </span>
                </div>
                <div className="flex gap-2">{actions(item, "h-11 flex-1")}</div>
              </div>
            ))}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>학생명</TableHead>
                <TableHead>기존 학년/반/번호</TableHead>
                <TableHead>요청한 학년/반/번호</TableHead>
                <TableHead>처리</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.changeId}>
                  <TableCell>
                    <NameCell name={item.studentName} />
                  </TableCell>
                  <TableCell>{slotLabel(item.from, gradeLabel)}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      {slotLabel(item.to, gradeLabel)}
                      <Chip tone="Neutral">신청 중</Chip>
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="flex justify-end gap-2">
                      {actions(item, "h-8")}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {items.length === 0 && (
        <EmptyMessage body="승인 대기가 없어요. 학생 조회와 이력 탭에서 학생의 학년과 반 이력을 볼 수 있어요" />
      )}
      {mobile ? (
        <LoadMore
          shown={items.length}
          total={list.data.total}
          unit="건"
          onMore={list.fetchMore}
        />
      ) : (
        <Pager
          page={list.data.page}
          totalPages={list.data.pageCount}
          onPageChange={setPage}
        />
      )}
      {items
        .filter((item) => item.gradeChanges)
        .map((item) => (
          <p key={item.changeId} className="text-app-body text-ink-sub">
            {`${item.studentName}: 학년이 바뀌면 목표관리 D-day와 내신 기준이 바뀌어요`}
          </p>
        ))}
      {rejecting && (
        <RejectDialog
          onConfirm={(reason) => reject(rejecting, reason)}
          onClose={() => setRejecting(null)}
        />
      )}
    </section>
  );
}
