import { useMutation } from "@tanstack/react-query";
import { activityGroupLabel } from "@winning/shared/activity/group.js";
import {
  MANUAL_ACTIVITY_ERROR,
  MANUAL_ACTIVITY_LIMIT_MESSAGE,
} from "@winning/shared/growth/manual-activity.js";
import { type ReactNode, useId, useState } from "react";
import {
  CollectSection,
  NoticeBox,
} from "@/components/growth/collect/CollectSection";
import {
  DELETE_FAILED_MESSAGE,
  EMPTY_MANUAL_FORM,
  GRADE_OPTIONS,
  type ManualField,
  type ManualForm,
  type ManualValue,
  removeManualActivity,
  SAVE_FAILED_MESSAGE,
  SEMESTER_OPTIONS,
  saveManualActivity,
  validateManualForm,
} from "@/components/growth/collect/manualActivity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { siteWording } from "@/config/wording";
import type { ActivityView } from "@/lib/growth/api";
import { ApiError } from "@/lib/http/client";

const SELECT_CLASS =
  "h-10 w-full rounded-lg border border-input bg-white px-2.5 text-app-body text-ink-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none";

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error: string | undefined;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-app-label font-semibold text-ink-strong"
      >
        {label}
      </label>
      {children(id)}
      {error && <p className="text-app-caption text-error">{error}</p>}
    </div>
  );
}

/** 활동 직접 입력 카드(No.41). 저장한 직접 입력 행은 본인이 삭제할 수 있다(서버가 본인 manual 행만 지운다). */
export function ManualActivityCard({
  manualActivities,
  onChanged,
  sectionRef,
}: {
  manualActivities: ActivityView[];
  /** 추가나 삭제가 끝난 뒤 summary 를 다시 부른다. */
  onChanged: () => void;
  sectionRef?: React.Ref<HTMLElement> | undefined;
}) {
  const [form, setForm] = useState<ManualForm>(EMPTY_MANUAL_FORM);
  const [errors, setErrors] = useState<Partial<Record<ManualField, string>>>(
    {},
  );
  const [message, setMessage] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (value: ManualValue) => saveManualActivity(value),
    onSuccess: () => {
      setForm(EMPTY_MANUAL_FORM);
      onChanged();
    },
    onError: (error) =>
      setMessage(
        error instanceof ApiError && error.code === MANUAL_ACTIVITY_ERROR.LIMIT
          ? MANUAL_ACTIVITY_LIMIT_MESSAGE
          : SAVE_FAILED_MESSAGE,
      ),
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeManualActivity(id),
    onSuccess: onChanged,
    onError: () => setMessage(DELETE_FAILED_MESSAGE),
  });

  const set = <K extends ManualField>(field: K, value: ManualForm[K]) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  const submit = () => {
    if (save.isPending) return;
    setMessage(null);
    const checked = validateManualForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    save.mutate(checked.value);
  };

  const removeActivity = (id: string) => {
    setMessage(null);
    remove.mutate(id);
  };

  const text = (field: ManualField, label: string) => (
    <Field label={label} error={errors[field]}>
      {(id) => (
        <Input
          id={id}
          value={form[field]}
          placeholder="입력"
          aria-invalid={errors[field] ? true : undefined}
          onChange={(e) => set(field, e.target.value as never)}
          className="h-10"
        />
      )}
    </Field>
  );

  return (
    <CollectSection
      title="활동 직접 입력"
      description={siteWording(
        "위닝에 없는 활동을 직접 적어요. 집계와 A부터 E 판정에 함께 써요.",
      )}
      sectionRef={sectionRef}
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label="학년" error={errors.gradeLabel}>
          {(id) => (
            <select
              id={id}
              value={form.gradeLabel}
              className={SELECT_CLASS}
              onChange={(e) =>
                set("gradeLabel", e.target.value as ManualForm["gradeLabel"])
              }
            >
              <option value="">예: 1학년</option>
              {GRADE_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g[1]}학년
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="학기" error={errors.semester}>
          {(id) => (
            <select
              id={id}
              value={form.semester}
              className={SELECT_CLASS}
              onChange={(e) =>
                set("semester", e.target.value as ManualForm["semester"])
              }
            >
              <option value="">예: 2학기</option>
              {SEMESTER_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}학기
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="과목 또는 영역" error={errors.subjectGroup}>
          {(id) => (
            <Input
              id={id}
              value={form.subjectGroup}
              placeholder="예: 통합사회"
              aria-invalid={errors.subjectGroup ? true : undefined}
              onChange={(e) => set("subjectGroup", e.target.value)}
              className="h-10"
            />
          )}
        </Field>
      </div>
      <div className="mt-4 flex flex-col gap-4">
        {text("topic", "주제")}
        {text("concept", "개념")}
        {text("method", "방법")}
        {text("result", "결과")}
        {text("limitation", "한계")}
      </div>

      {message && (
        <div className="mt-3">
          <NoticeBox tone="warn" role="alert">
            {message}
          </NoticeBox>
        </div>
      )}

      <div className="mt-4">
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={save.isPending}
          onClick={submit}
        >
          활동 추가
        </Button>
      </div>

      {manualActivities.length > 0 && (
        <ul className="mt-5 border-t border-line/60 pt-3">
          {manualActivities.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-3 py-2 text-app-label"
            >
              <span className="min-w-0 truncate text-ink-strong">
                {[
                  a.gradeLabel && a.semester
                    ? `${a.gradeLabel[1]}학년 ${a.semester}학기`
                    : null,
                  activityGroupLabel(a.subjectGroup, a.subject),
                  a.topic,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={remove.isPending}
                onClick={() => removeActivity(a.id)}
                aria-label={`${a.topic ?? "직접 입력 활동"} 삭제`}
              >
                삭제
              </Button>
            </li>
          ))}
        </ul>
      )}
    </CollectSection>
  );
}
