// W6a 학생 상세의 추가 반 구역(QA 65). 추가 반을 칩으로 보여주고, 관리 권한이 있으면 더하고 뺀다.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { studentDetailResponseSchema } from "@winning/shared/console/students/detail.js";
import { extraClassResponseSchema } from "@winning/shared/console/students/extra-classes.js";
import { X } from "lucide-react";
import { useRef, useState } from "react";
import type { z } from "zod";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/http/client";
import Chip from "@/pages/console/Chip";
import FilterSelect from "@/pages/console/FilterSelect";
import { NO_NUMBER_LABEL } from "@/pages/console/students/studentLabel";
import { useToast } from "@/pages/console/Toast";
import { studentClassesOf, useClasses } from "@/pages/console/useClasses";
import { CONSOLE_LIST_KEY } from "@/pages/console/usePagedList";

type ExtraClass = z.output<
  typeof studentDetailResponseSchema
>["extraClasses"][number];

interface PrimarySlot {
  grade: string | null;
  classId: string | null;
}

interface AddCallbacks {
  onSuccess: () => void;
  onSettled: () => void;
}

interface AddExtraClassProps {
  primary: PrimarySlot;
  extraClasses: ExtraClass[];
  onAdd: (classId: string, callbacks: AddCallbacks) => void;
  pending: boolean;
}

interface ExtraClassesSectionProps {
  studentId: string;
  primary: PrimarySlot;
  extraClasses: ExtraClass[];
  canManage: boolean;
}

const EMPTY_MESSAGE = "추가 반이 없어요";
const ADD_LABEL = "추가할 반";
const SELECT_PLACEHOLDER = "반 선택";
const NO_CANDIDATE_MESSAGE = "더할 수 있는 반이 없어요";
const FAILED_MESSAGE = "추가 반을 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요";
const ERROR_MESSAGES: Record<string, string> = {
  EXTRA_CLASS_NEEDS_PRIMARY: "반 배정이 없는 학생은 추가 반을 더할 수 없어요",
  EXTRA_CLASS_IS_PRIMARY: "기본 반과 같은 반은 더할 수 없어요",
  EXTRA_CLASS_GRADE_MISMATCH: "학년이 맞지 않는 반이에요",
  INVALID_CLASS: "선택한 반을 찾을 수 없어요",
  NOT_FOUND: "학생을 찾지 못했어요",
};

const failureMessage = (error: unknown) =>
  (error instanceof ApiError && ERROR_MESSAGES[error.code]) || FAILED_MESSAGE;

function AddExtraClass({
  primary,
  extraClasses,
  onAdd,
  pending,
}: AddExtraClassProps) {
  const classes = useClasses();
  const [classId, setClassId] = useState("");
  // 상태가 다시 그려지기 전에 들어오는 두 번째 클릭을 막는다.
  const submitting = useRef(false);
  const submit = () => {
    if (submitting.current) return;
    submitting.current = true;
    onAdd(classId, {
      onSuccess: () => setClassId(""),
      onSettled: () => {
        submitting.current = false;
      },
    });
  };
  if (!classes.data) return null;
  const taken = new Set(extraClasses.map((c) => c.classId));
  const candidates = studentClassesOf(classes.data, primary.grade ?? "", "")
    // 학년이 빈 학생의 추가 반은 학년 없는 학급만 DB 가 받는다.
    .filter((c) => primary.grade || c.grade === null)
    .filter((c) => c.id !== primary.classId && !taken.has(c.id));
  if (candidates.length === 0)
    return (
      <p className="text-app-label text-ink-sub">{NO_CANDIDATE_MESSAGE}</p>
    );
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-[10rem] flex-1">
        <FilterSelect
          variant="stacked"
          label={ADD_LABEL}
          value={classId}
          options={[
            { value: "", label: SELECT_PLACEHOLDER },
            ...candidates.map((c) => ({
              value: c.id,
              label: `${c.groupName ? `${c.groupName} ` : ""}${c.name}반`,
            })),
          ]}
          onChange={setClassId}
        />
      </div>
      <Button
        type="button"
        disabled={!classId || pending}
        onClick={submit}
        className="h-10 rounded-lg px-5 text-app-label font-semibold disabled:opacity-40"
      >
        추가
      </Button>
    </div>
  );
}

export default function ExtraClassesSection({
  studentId,
  primary,
  extraClasses,
  canManage,
}: ExtraClassesSectionProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [removing, setRemoving] = useState<ExtraClass | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: ["console", "student-detail", studentId],
    });
    void queryClient.invalidateQueries({ queryKey: CONSOLE_LIST_KEY });
  };
  const add = useMutation({
    mutationFn: (classId: string) =>
      api
        .post("console/students/extra-classes", {
          json: { studentId, classId },
        })
        .json(extraClassResponseSchema),
    onSuccess: () => {
      refresh();
      toast.show({ tone: "Success", message: "추가 반을 더했어요" });
    },
    onError: (error) =>
      toast.show({ tone: "Error", message: failureMessage(error) }),
  });
  const remove = useMutation({
    mutationFn: (classId: string) =>
      api
        .post("console/students/extra-classes/delete", {
          json: { studentId, classId },
        })
        .json(extraClassResponseSchema),
    onSuccess: () => {
      setRemoving(null);
      refresh();
      toast.show({ tone: "Success", message: "추가 반에서 뺐어요" });
    },
    onError: (error) => {
      setRemoving(null);
      toast.show({ tone: "Error", message: failureMessage(error) });
    },
  });

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-app-body font-semibold text-ink-strong">추가 반</h3>
      {extraClasses.length === 0 ? (
        <p className="text-app-label text-ink-sub">{EMPTY_MESSAGE}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {extraClasses.map((c) => (
            <li key={c.classId} className="inline-flex items-center gap-1.5">
              <Chip tone="Neutral">
                <span className="wrap-anywhere">{`추가 반 ${c.className}`}</span>
              </Chip>
              <span className="text-app-caption text-ink-sub">
                {NO_NUMBER_LABEL}
              </span>
              {canManage && (
                <button
                  type="button"
                  aria-label={`추가 반 ${c.className} 빼기`}
                  onClick={() => setRemoving(c)}
                  className="flex size-6 items-center justify-center text-ink-sub"
                >
                  <X aria-hidden className="size-[0.875rem]" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <AddExtraClass
          primary={primary}
          extraClasses={extraClasses}
          pending={add.isPending}
          onAdd={(classId, callbacks) => add.mutate(classId, callbacks)}
        />
      )}
      <Dialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
      >
        <DialogContentBox
          showCloseButton={false}
          overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-none"
          className="gap-5 rounded-2xl px-5 pt-7 pb-6 shadow-popover ring-0 sm:max-w-[27.5rem]"
        >
          {removing && (
            <>
              <DialogTitle className="break-words text-app-dialog-title font-semibold tracking-[-0.02em] text-ink-strong">
                {removing.className}반을 추가 반에서 뺄까요?
              </DialogTitle>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRemoving(null)}
                  className="h-10 rounded-lg border-line px-5 text-app-label font-semibold text-primary"
                >
                  취소
                </Button>
                <Button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(removing.classId)}
                  className="h-10 rounded-lg bg-error px-5 text-app-label font-semibold text-primary-foreground disabled:opacity-40"
                >
                  빼기
                </Button>
              </div>
            </>
          )}
        </DialogContentBox>
      </Dialog>
    </section>
  );
}
