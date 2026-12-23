// W14c 이름 수정. 이름만 고치고 아이디, 전화번호, 담당 학급은 그대로다(교 #117 10/30 답변).
// 담당 학급 변경과 추가는 W16 교사 계정 관리에서 한다.

import { useMutation } from "@tanstack/react-query";
import {
  type NameRequest,
  nameResponseSchema,
} from "@winning/shared/console/teachers/name.js";
import { useState } from "react";
import { api } from "@/lib/http/client";
import Notice from "@/pages/console/Notice";
import TextField from "@/pages/console/TextField";
import { failureMessage } from "@/pages/console/teachers/roster";
import TeacherDialog, {
  CancelButton,
  ConfirmButton,
  DialogFooter,
} from "@/pages/console/teachers/TeacherDialog";

interface EditNameDialogProps {
  teacher: { id: string; name: string };
  onSaved: () => void;
  onClose: () => void;
}

const FAILED_MESSAGE = "이름을 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요";

export default function EditNameDialog({
  teacher,
  onSaved,
  onClose,
}: EditNameDialogProps) {
  const [name, setName] = useState(teacher.name);
  const trimmed = name.trim();

  const save = useMutation({
    mutationFn: (body: NameRequest) =>
      api
        .patch("console/teachers/name", { json: body })
        .json(nameResponseSchema),
    onSuccess: onSaved,
  });
  const error = save.error ? failureMessage(save.error, FAILED_MESSAGE) : null;

  return (
    <TeacherDialog title="이름 수정" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <TextField
          label="이름"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Notice tone="Info">
          이름만 고칠 수 있어요. 아이디와 전화번호, 이미 등록된 학생의 반은
          그대로예요
        </Notice>
        {error && <Notice tone="Danger">{error}</Notice>}
      </div>
      <DialogFooter>
        <CancelButton onClick={onClose} />
        <ConfirmButton
          disabled={
            trimmed === "" || trimmed === teacher.name || save.isPending
          }
          onClick={() => save.mutate({ teacherId: teacher.id, name: trimmed })}
        >
          저장
        </ConfirmButton>
      </DialogFooter>
    </TeacherDialog>
  );
}
