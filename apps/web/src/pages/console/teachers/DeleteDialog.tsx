// W14d 한 명 삭제 확인 창(교 #118, #204). 재학생 수와 연결 계정 삭제를 알린다. 학생 정보는 남고 담임 표시는 "(미등록)"이 된다.

import { useMutation } from "@tanstack/react-query";
import {
  type DeleteRequest,
  deleteResponseSchema,
} from "@winning/shared/console/teachers/delete.js";
import { TriangleAlert } from "lucide-react";
import { api } from "@/lib/http/client";
import Notice from "@/pages/console/Notice";
import {
  failureMessage,
  type TeacherSummary,
} from "@/pages/console/teachers/roster";
import TeacherDialog, {
  CancelButton,
  ConfirmButton,
  DialogFooter,
} from "@/pages/console/teachers/TeacherDialog";

interface DeleteDialogProps {
  teacher: Pick<TeacherSummary, "id" | "name" | "activeStudents">;
  onDeleted: () => void;
  onClose: () => void;
}

const FAILED_MESSAGE = "선생님을 삭제하지 못했어요. 잠시 뒤 다시 시도해 주세요";

/** 삭제 요청. 실패하면 error 에 창에 보일 문구가 담긴다. */
export function useDeleteTeachers(onDeleted: () => void) {
  const remove = useMutation({
    mutationFn: (teacherIds: DeleteRequest["teacherIds"]) =>
      api
        .post("console/teachers/delete", {
          json: { teacherIds } satisfies DeleteRequest,
        })
        .json(deleteResponseSchema),
    onSuccess: () => onDeleted(),
  });
  const error = remove.error
    ? failureMessage(remove.error, FAILED_MESSAGE)
    : null;
  return { remove, error };
}

/** 선생님 삭제 창 맨 위 경고(QA 53). 한 명 삭제와 선택, 일괄 삭제가 같이 쓴다. */
export function DeleteWarning() {
  return (
    <Notice tone="Danger">
      <span className="flex items-center gap-2 font-semibold">
        <TriangleAlert aria-hidden className="size-4 shrink-0" />
        삭제하면 되돌릴 수 없어요
      </span>
    </Notice>
  );
}

export default function DeleteDialog({
  teacher,
  onDeleted,
  onClose,
}: DeleteDialogProps) {
  const { remove, error } = useDeleteTeachers(onDeleted);

  return (
    <TeacherDialog
      title={`${teacher.name} 선생님을 삭제할까요?`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-3 text-app-body text-ink">
        <DeleteWarning />
        <p>{`이 선생님이 맡은 반의 재학생 ${teacher.activeStudents}명은 그대로 남고, 담임 선생님 표시는 (미등록)으로 바뀌어요. 반은 그대로 남아요.`}</p>
        <p>연결 계정도 함께 삭제돼요. 학생 정보는 그대로 남아요</p>
        {error && <Notice tone="Danger">{error}</Notice>}
      </div>
      <DialogFooter>
        <CancelButton onClick={onClose} />
        <ConfirmButton
          tone="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate([teacher.id])}
        >
          삭제
        </ConfirmButton>
      </DialogFooter>
    </TeacherDialog>
  );
}
