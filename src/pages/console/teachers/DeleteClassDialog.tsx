// QA 51 빈 반 삭제 확인 창. 학생, 대기 명단, 담당 선생님이 없는 반만 서버가 지운다(409 면 그 문구를 보인다).
// 이미 지워진 반(404)은 내가 누른 삭제가 끝난 것과 같아서 성공으로 닫는다.

import { useMutation } from "@tanstack/react-query";
import {
  type deleteRequestSchema,
  deleteResponseSchema,
} from "@winning/shared/console/classes/delete.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import Notice from "@/pages/console/Notice";
import TeacherDialog, {
  CancelButton,
  ConfirmButton,
  DialogFooter,
} from "@/pages/console/teachers/TeacherDialog";

interface DeleteClassDialogProps {
  classId: string;
  /** "중3 1반" 같은 반 표기. */
  label: string;
  onDeleted: () => void;
  onClose: () => void;
}

const FAILED_MESSAGE = "반을 삭제하지 못했어요. 잠시 뒤 다시 시도해 주세요";

export default function DeleteClassDialog({
  classId,
  label,
  onDeleted,
  onClose,
}: DeleteClassDialogProps) {
  const remove = useMutation({
    mutationFn: async () => {
      const json: z.input<typeof deleteRequestSchema> = { classId };
      try {
        await api
          .post("console/classes/delete", { json })
          .json(deleteResponseSchema);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return;
        throw new Error(
          error instanceof ApiError && error.problem
            ? error.detail
            : FAILED_MESSAGE,
        );
      }
    },
    onSuccess: onDeleted,
  });

  return (
    <TeacherDialog title={`${label}을 삭제할까요?`} onClose={onClose}>
      <div className="flex flex-col gap-3 text-app-body text-ink">
        <p>비어 있는 반이라 삭제하면 선생님 목록에서 사라져요</p>
        {remove.isError && (
          <Notice tone="Danger">{remove.error.message}</Notice>
        )}
      </div>
      <DialogFooter>
        <CancelButton onClick={onClose} />
        <ConfirmButton
          tone="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          삭제
        </ConfirmButton>
      </DialogFooter>
    </TeacherDialog>
  );
}
