// W14b 개별 등록. 이름과 전화번호는 필수, 학년그룹과 반은 선택이고 여러 줄을 더할 수 있다(교 #115, #219).
// 같은 이름과 전화번호면 새 아이디 없이 담당 반만 추가하고(same-person, class-added), 이름만 같으면 다른 선생님이다(same-name).
// 전화번호만 같거나 이미 담임이 있는 학급은 서버가 거절하고 그 문구를 창에 보인다(error).

import { useMutation } from "@tanstack/react-query";
import {
  type RegisterRequest,
  registerResponseSchema,
} from "@winning/shared/console/teachers/register.js";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/http/client";
import Notice from "@/pages/console/Notice";
import TextField from "@/pages/console/TextField";
import ClassRowFields, {
  EMPTY_CLASS,
  toClassBody,
} from "@/pages/console/teachers/ClassRowFields";
import IssuedPanel from "@/pages/console/teachers/IssuedPanel";
import {
  classText,
  failureMessage,
  type TeacherSummary,
} from "@/pages/console/teachers/roster";
import TeacherDialog, {
  CancelButton,
  ConfirmButton,
  DialogFooter,
} from "@/pages/console/teachers/TeacherDialog";
import type { ClassInput, IssuedRow } from "@/pages/console/teachers/types";
import { useGradeLabel, useIsAcademy } from "@/pages/console/useConsoleMe";
import { useGroups } from "@/pages/console/useGroups";

interface RegisterDialogProps {
  /** 같은 이름 안내를 위한 이미 등록된 선생님들. */
  existing: TeacherSummary[];
  onDone: () => void;
  onClose: () => void;
}

const FAILED_MESSAGE = "선생님을 등록하지 못했어요. 잠시 뒤 다시 시도해 주세요";
const CLASS_INCOMPLETE_MESSAGE = "학년과 반을 함께 입력해 주세요";

const withBan = (name: string) => (name.endsWith("반") ? name : `${name}반`);

export default function RegisterDialog({
  existing,
  onDone,
  onClose,
}: RegisterDialogProps) {
  const gradeLabel = useGradeLabel();
  const academy = useIsAcademy();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const nextId = useRef(1);
  const [rows, setRows] = useState<{ id: number; value: ClassInput }[]>([
    { id: 0, value: EMPTY_CLASS },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedRow[] | null>(null);
  /** 같은 선생님이라 반만 더했을 때의 결과 문구. */
  const [added, setAdded] = useState<string | null>(null);
  const groups = useGroups();

  const sameName = existing.some(
    (t) => t.name === name.trim() && name.trim() !== "",
  );

  const register = useMutation({
    mutationFn: (body: RegisterRequest) =>
      api
        .post("console/teachers/register", { json: body })
        .json(registerResponseSchema),
    onMutate: () => setError(null),
    onSuccess: (result, body) => {
      const classes = body.classes ?? [];
      onDone();
      if (!result.tempPassword) {
        const groupName = (id?: string) =>
          groups.data?.find((g) => g.id === id)?.name ?? null;
        const labels = classes.map((c) =>
          classText(
            { grade: c.grade, groupName: groupName(c.groupId), name: c.name },
            gradeLabel,
          ),
        );
        setAdded(
          labels.length > 0
            ? `${body.name} 선생님의 담당 반에 ${labels.join(", ")}을 추가했어요. 새 아이디는 만들지 않았어요`
            : "이미 등록된 선생님이라 새 아이디는 만들지 않았어요",
        );
        return;
      }
      setIssued([
        {
          name: body.name,
          phoneLast4: body.phone.replace(/\D/g, "").slice(-4),
          grade: classes.map((c) => gradeLabel(c.grade)).join(", "),
          className: classes.map((c) => withBan(c.name)).join(", "),
          loginId: result.loginId,
          tempPassword: result.tempPassword,
        },
      ]);
    },
    onError: (e) => {
      const message = failureMessage(e, FAILED_MESSAGE);
      const existingLoginId =
        e instanceof ApiError ? e.problem?.existingLoginId : undefined;
      setError(
        typeof existingLoginId === "string"
          ? `${message} 기존 아이디는 ${existingLoginId} 예요`
          : message,
      );
    },
  });

  const submit = () => {
    const classes = toClassBody(rows.map((r) => r.value));
    if (!classes) {
      setError(CLASS_INCOMPLETE_MESSAGE);
      return;
    }
    register.mutate({ name: name.trim(), phone: phone.trim(), classes });
  };

  if (issued) {
    return (
      <TeacherDialog title="계정을 만들었어요" onClose={onClose}>
        <IssuedPanel rows={issued} onClose={onClose} />
      </TeacherDialog>
    );
  }
  if (added) {
    return (
      <TeacherDialog title="담당 반을 추가했어요" onClose={onClose}>
        <p className="text-app-body text-ink">{added}</p>
        <DialogFooter>
          <CancelButton onClick={onClose}>닫기</CancelButton>
        </DialogFooter>
      </TeacherDialog>
    );
  }

  return (
    <TeacherDialog title="개별 등록" onClose={onClose} wide>
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <TextField
            label="이름"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="전화번호"
            inputMode="tel"
            value={phone}
            placeholder="010-0000-0000"
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        {sameName && (
          <Notice tone="Info">
            이름이 같은 선생님이 이미 있어요. 전화번호도 같으면 그 아이디에 반만
            더하고, 다르면 이름이 같은 다른 선생님으로 새 아이디를 만들어요
          </Notice>
        )}
        {rows.map((row) => (
          <ClassRowFields
            key={row.id}
            value={row.value}
            groups={groups.data ?? []}
            academy={academy}
            onChange={(next) =>
              setRows((prev) =>
                prev.map((r) => (r.id === row.id ? { ...r, value: next } : r)),
              )
            }
          />
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setRows((prev) => [
                ...prev,
                { id: nextId.current++, value: EMPTY_CLASS },
              ])
            }
            className="h-10 rounded-lg border-line px-5 text-app-label font-semibold text-primary"
          >
            학년-반 추가
          </Button>
        </div>
        <Notice tone="Info">
          학년과 반은 선택이에요. 담임 선생님을 맡지 않으면 비워 두고 나중에
          계정 관리에서 배정해요
        </Notice>
        {error && <Notice tone="Danger">{error}</Notice>}
      </div>
      <DialogFooter>
        <CancelButton onClick={onClose} />
        <ConfirmButton
          disabled={
            name.trim() === "" || phone.trim() === "" || register.isPending
          }
          onClick={submit}
        >
          등록
        </ConfirmButton>
      </DialogFooter>
    </TeacherDialog>
  );
}
