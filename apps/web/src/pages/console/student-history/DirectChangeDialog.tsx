// W13b 학생 정보 직접 변경 창(관리자). 학년, 그룹, 반, 번호를 고치고 이력 사유를 남긴다.
// 그룹은 반 선택지를 거르는 용도이고 서버에는 반(classId)만 보낸다. 바뀐 것이 없으면 저장을 막는다.

import { useMutation, useQuery } from "@tanstack/react-query";
import { schoolYearResponseSchema } from "@winning/shared/console/school-year.js";
import {
  enrollmentRequestSchema,
  enrollmentResponseSchema,
} from "@winning/shared/console/students/enrollment.js";
import type { StudentItem } from "@winning/shared/console/students/history.js";
import { useState } from "react";
import type { z } from "zod";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/http/client";
import {
  CONFLICT_MESSAGE,
  NUMBER_INVALID_MESSAGE,
  numberTakenMessage,
  parseNumber,
} from "@/pages/console/enrollmentEdit";
import FilterSelect from "@/pages/console/FilterSelect";
import Notice from "@/pages/console/Notice";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";
import TextField from "@/pages/console/TextField";
import { useToast } from "@/pages/console/Toast";
import {
  studentClassesOf,
  studentGradesOf,
  studentGroupsOf,
  useClasses,
  writableClasses,
} from "@/pages/console/useClasses";
import { useGradeLabel, useIsPremium } from "@/pages/console/useConsoleMe";

interface DirectChangeDialogProps {
  student: StudentItem;
  onSaved: () => void;
  /** 다른 분이 먼저 바꿨을 때. 목록을 다시 불러와 student 의 version 이 새로 오게 한다. */
  onConflict: () => void;
  onClose: () => void;
}

interface DirectChangeDialogProps {
  student: StudentItem;
  onSaved: () => void;
  /** 다른 분이 먼저 바꿨을 때. 목록을 다시 불러와 student 의 version 이 새로 오게 한다. */
  onConflict: () => void;
  onClose: () => void;
}

const REASONS = [
  ["auto", "자동"],
  ["promotion", "진급"],
  ["class_change", "반 변경"],
  ["number_change", "번호 변경"],
  ["transfer", "전입과 전학"],
  ["correction", "정정"],
] as const;

const NONE = { value: "", label: "선택" };
const GRADE_REQUIRED_NOTICE = "학년을 먼저 골라 주세요";

export default function DirectChangeDialog({
  student,
  onSaved,
  onConflict,
  onClose,
}: DirectChangeDialogProps) {
  const gradeLabel = useGradeLabel();
  const isPremium = useIsPremium();
  const toast = useToast();
  const { enrollment } = student;
  // 처음 열 때의 값. 목록이 다시 불러와져도 입력값과 비교할 기준은 그대로다.
  const [initial] = useState({
    grade: enrollment.grade ?? "",
    groupId: enrollment.groupId ?? "",
    classId: enrollment.classId ?? "",
    number: enrollment.number === null ? "" : String(enrollment.number),
  });
  const [grade, setGrade] = useState(initial.grade);
  const [groupId, setGroupId] = useState(initial.groupId);
  const [classId, setClassId] = useState(initial.classId);
  const [number, setNumber] = useState(initial.number);
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const saveEnrollment = useMutation({
    mutationFn: (body: z.input<typeof enrollmentRequestSchema>) =>
      api
        .patch("console/students/enrollment", { json: body })
        .json(enrollmentResponseSchema),
  });
  const [numberError, setNumberError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const schoolYear = useQuery({
    queryKey: ["console", "school-year", "current"],
    queryFn: async ({ signal }) => {
      const body = await api
        .get("console/school-year", { signal })
        .json(schoolYearResponseSchema.pick({ schoolYear: true }));
      return body.schoolYear;
    },
    retry: false,
  });
  const currentYear = schoolYear.data;
  const applyYear = pickedYear ?? currentYear;
  const classes = useClasses(applyYear === currentYear ? undefined : applyYear);
  const ready =
    currentYear !== undefined && applyYear !== undefined && classes.data;

  const changeYear = (year: number) => {
    setPickedYear(year);
    setClassId("");
  };
  const changeGrade = (next: string) => {
    setGrade(next);
    // 다학년 학급은 학생의 학년이 바뀌어도 그대로 받으므로 고른 학급과 그룹을 지우지 않는다.
    if (classes.data?.find((c) => c.id === classId)?.grade === null) return;
    setGroupId("");
    setClassId("");
  };

  const options = classes.data ?? [];
  // 일반 기관은 학년 없이 반을 쓸 수 없다.
  const gradeRequired = grade === "" && !isPremium;
  const writable = writableClasses(options, grade, isPremium);

  const changed =
    grade !== initial.grade ||
    classId !== initial.classId ||
    number.trim() !== initial.number ||
    applyYear !== currentYear;

  const save = async () => {
    // 번호 칸을 고치지 않았으면 저장된 번호를 그대로 두고, 고친 입력만 검사한다.
    const edited = number.trim() !== initial.number;
    const parsedNumber = edited ? parseNumber(number) : enrollment.number;
    if (parsedNumber === undefined) {
      setNumberError(NUMBER_INVALID_MESSAGE);
      return;
    }
    setNumberError(null);
    setNotice(null);
    try {
      await saveEnrollment.mutateAsync({
        studentId: student.studentId,
        expectedVersion: enrollment.version,
        grade: enrollmentRequestSchema.shape.grade.parse(grade || null),
        classId: classId || null,
        number: parsedNumber,
        reason: enrollmentRequestSchema.shape.reason.parse(reason || null),
        applyYear,
      });
      toast.show({
        tone: "Success",
        message: `${student.name} 학생 정보를 바꿨어요`,
      });
      onSaved();
    } catch (error) {
      if (error instanceof ApiError && error.code === "NUMBER_TAKEN")
        setNumberError(numberTakenMessage(error, gradeLabel));
      else if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
        setNotice(CONFLICT_MESSAGE);
        onConflict();
      } else
        setNotice(
          error instanceof ApiError
            ? (error.problem?.detail ?? SAVE_FAILED_MESSAGE)
            : SAVE_FAILED_MESSAGE,
        );
    }
  };

  const current = [
    `${enrollment.grade ? gradeLabel(enrollment.grade) : ""} ${enrollment.className ? `${enrollment.className}반` : ""} ${enrollment.number === null ? "" : `${enrollment.number}번`}`
      .replace(/\s+/g, " ")
      .trim(),
    student.groupName ?? "그룹 없음",
  ].join(", ");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox
        showCloseButton={false}
        overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-none"
        className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-2xl px-5 pt-7 pb-6 shadow-popover ring-0 sm:max-w-[32.5rem]"
      >
        <DialogTitle className="text-app-dialog-title font-semibold tracking-[-0.02em] text-ink-strong">
          학생 정보 직접 변경
        </DialogTitle>
        <div className="flex flex-col gap-1">
          <p className="break-words text-app-label text-ink-strong">{`대상 학생: ${student.name}`}</p>
          <p className="break-words text-app-caption text-ink-sub">{`지금 ${current}`}</p>
        </div>
        {ready && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <FilterSelect
                variant="stacked"
                label="새 학년"
                value={grade}
                options={[
                  // 학년 없음은 처음부터 비어 있는 학생에게만. 한 번 채운 학년은 창에서 비우지 않는다.
                  ...(initial.grade === ""
                    ? [{ value: "", label: "학년 없음" }]
                    : []),
                  ...studentGradesOf(options).map((g) => ({
                    value: g,
                    label: gradeLabel(g),
                  })),
                ]}
                onChange={changeGrade}
              />
              <FilterSelect
                variant="stacked"
                label="새 그룹(구분되어 있으면 입력, 없으면 빈칸)"
                value={groupId}
                options={[
                  { value: "", label: "그룹 없음" },
                  ...studentGroupsOf(writable, grade).map((g) => ({
                    value: g.id,
                    label: g.name,
                  })),
                ]}
                onChange={(next) => {
                  setGroupId(next);
                  setClassId("");
                }}
              />
              <FilterSelect
                variant="stacked"
                label="새 반"
                value={classId}
                options={[
                  NONE,
                  ...studentClassesOf(writable, grade, groupId).map((c) => ({
                    value: c.id,
                    label: `${c.groupName ? `${c.groupName} ` : ""}${c.name}반`,
                  })),
                ]}
                onChange={setClassId}
              />
            </div>
            {gradeRequired && (
              <Notice tone="Info">{GRADE_REQUIRED_NOTICE}</Notice>
            )}
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="새 번호"
                inputMode="numeric"
                value={number}
                error={numberError}
                onChange={(e) => {
                  setNumber(e.target.value);
                  setNumberError(null);
                }}
              />
              <FilterSelect
                variant="stacked"
                label="적용 학년도"
                value={String(applyYear)}
                options={[currentYear, currentYear + 1].map((y) => ({
                  value: String(y),
                  label: String(y),
                }))}
                onChange={(y) => changeYear(Number(y))}
              />
            </div>
            <FilterSelect
              variant="stacked"
              label="사유"
              value={reason}
              options={[
                NONE,
                ...REASONS.map(([value, label]) => ({ value, label })),
              ]}
              onChange={setReason}
            />
            <p className="text-app-caption text-ink-sub">
              사유: 자동, 진급, 반 변경, 번호 변경, 전입과 전학, 정정 중 선택
            </p>
          </div>
        )}
        <p className="text-app-caption text-ink-sub">
          옮길 반에 담임 선생님이 없으면 안내만 하고 바로 반영해요
        </p>
        {notice && <Notice tone="Danger">{notice}</Notice>}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 rounded-lg border-line px-5 text-app-label font-semibold text-primary"
          >
            취소
          </Button>
          <Button
            type="button"
            disabled={
              !ready ||
              !changed ||
              classId === "" ||
              gradeRequired ||
              saveEnrollment.isPending
            }
            onClick={() => void save()}
            className="h-10 rounded-lg px-5 text-app-label font-semibold disabled:opacity-40"
          >
            저장
          </Button>
        </div>
      </DialogContentBox>
    </Dialog>
  );
}
