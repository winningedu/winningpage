// W11 그룹 관리. 등록된 그룹을 보여주고 추가, 삭제한다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type deleteGroupRequestSchema,
  deleteGroupResponseSchema,
} from "@winning/shared/console/groups/delete.js";
import {
  type ConsoleGroup,
  type createGroupRequestSchema,
  createGroupResponseSchema,
} from "@winning/shared/console/groups.js";
import { X } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/http/client";
import Chip from "@/pages/console/Chip";
import Notice from "@/pages/console/Notice";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";
import TextField from "@/pages/console/TextField";
import { useToast } from "@/pages/console/Toast";
import { GROUPS_KEY, useGroups } from "@/pages/console/useGroups";

// 서버가 problem 으로 답한 실패는 그 문구를, 응답이 없거나 problem 이 아니면 저장 실패 문구를 보인다.
const failureMessage = (error: unknown) =>
  error instanceof ApiError && error.problem
    ? error.detail
    : SAVE_FAILED_MESSAGE;

export default function GroupManager() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [target, setTarget] = useState<ConsoleGroup | null>(null);
  const blocked = target !== null && target.studentCount > 0;
  const list = useGroups();
  const groups = list.data;
  const loadFailed = list.isError;

  const add = useMutation({
    mutationFn: (json: z.input<typeof createGroupRequestSchema>) =>
      api.post("console/groups", { json }).json(createGroupResponseSchema),
    onSuccess: async () => {
      setName("");
      await queryClient.invalidateQueries({ queryKey: GROUPS_KEY });
    },
    onError: (error) =>
      toast.show({ tone: "Error", message: failureMessage(error) }),
  });

  const remove = useMutation({
    mutationFn: (json: z.input<typeof deleteGroupRequestSchema>) =>
      api
        .post("console/groups/delete", { json })
        .json(deleteGroupResponseSchema),
    onSuccess: async () => {
      setTarget(null);
      await queryClient.invalidateQueries({ queryKey: GROUPS_KEY });
    },
    onError: (error) =>
      toast.show({ tone: "Error", message: failureMessage(error) }),
  });

  return (
    <section className="flex flex-col gap-4 md:border-t md:border-line md:pt-8">
      <h2 className="text-lg font-semibold tracking-[-0.02em] text-ink-strong">
        그룹 관리
      </h2>
      <p className="text-app-body text-ink-sub">
        운영하고 있는 그룹 이름을 등록합니다. 등록한 이름이 학생정보편집,
        담당반배정, 필터에서 나타납니다.
      </p>
      <div className="flex flex-col items-start gap-3">
        <TextField
          label="그룹(구분되어 있으면 입력, 없으면 빈칸)"
          placeholder="예: A그룹"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={add.isPending || name.trim() === ""}
          onClick={() => add.mutate({ name: name.trim() })}
          className="h-11 rounded-lg border-line px-5 text-app-label font-semibold text-primary max-md:w-full md:h-10"
        >
          추가
        </Button>
      </div>
      {loadFailed && (
        <Notice tone="Danger">
          그룹을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
        </Notice>
      )}
      {groups && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-app-label text-ink-sub">
            {groups.length === 0 ? "등록된 그룹: 없음" : "등록된 그룹"}
          </span>
          {groups.map((g) => (
            <span
              key={g.id}
              data-group-item
              className="inline-flex max-w-full items-center gap-0.5"
            >
              <Chip tone="Neutral">
                <span className="wrap-anywhere">{g.name}</span>
              </Chip>
              <button
                type="button"
                aria-label={`${g.name} 삭제`}
                onClick={() => setTarget(g)}
                className="flex size-6 items-center justify-center text-ink-sub"
              >
                <X aria-hidden className="size-[0.875rem]" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Dialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
      >
        <DialogContentBox
          showCloseButton={false}
          overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-none"
          className="gap-5 rounded-2xl px-5 pt-7 pb-6 shadow-popover ring-0 sm:max-w-[27.5rem]"
        >
          {target && (
            <>
              <DialogTitle className="break-words text-app-dialog-title font-semibold tracking-[-0.02em] text-ink-strong">
                {target.name}{" "}
                {blocked ? "그룹을 지울 수 없어요" : "그룹을 삭제할까요?"}
              </DialogTitle>
              <p className="text-app-body text-ink-strong">
                {blocked
                  ? `소속 학생이 ${target.studentCount}명 있어 지울 수 없어요. 학생정보편집에서 학생의 그룹을 먼저 바꿔 주세요. 추가 반으로만 속한 학생은 학생 관리에서 추가 반을 빼 주세요`
                  : "소속 학생이 없는 그룹이에요. 삭제하면 학생정보편집, 담당반배정, 필터의 보기에서 빠져요"}
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTarget(null)}
                  className="h-10 rounded-lg border-line px-5 text-app-label font-semibold text-primary"
                >
                  취소
                </Button>
                <Button
                  type="button"
                  disabled={remove.isPending || blocked}
                  onClick={() => remove.mutate({ groupId: target.id })}
                  className="h-10 rounded-lg bg-error px-5 text-app-label font-semibold text-primary-foreground disabled:opacity-40"
                >
                  삭제
                </Button>
              </div>
            </>
          )}
        </DialogContentBox>
      </Dialog>
    </section>
  );
}
