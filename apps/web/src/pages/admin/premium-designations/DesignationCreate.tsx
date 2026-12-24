import { designationGradeSchema } from "@winning/shared/premium/designation.js";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fitsStudent } from "@/lib/fitsStudent";
import {
  useClasses,
  useCreateDesignation,
  useStudentParents,
} from "@/pages/admin/premium-designations/api";
import { PREMIUM_DESIGNATIONS_PATH } from "@/pages/admin/premium-designations/paths";
import StudentPicker from "@/pages/admin/premium-designations/StudentPicker";
import TermFields from "@/pages/admin/premium-designations/TermFields";
import {
  EMPTY_STUDENT_FIELDS,
  EMPTY_TERM,
  isTermComplete,
  termBody,
} from "@/pages/admin/premium-designations/term";
import type { TermForm } from "@/pages/admin/premium-designations/types";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { ActionButton, Field, Select } from "@/pages/admin/shared/formFields";
import { problemDetail } from "@/pages/admin/shared/problemDetail";

export default function DesignationCreate() {
  const navigate = useNavigate();
  const [student, setStudent] = useState<{ id: string; name: string | null }>();
  const [classId, setClassId] = useState("");
  const [grade, setGrade] = useState("");
  const [term, setTerm] = useState<TermForm>(EMPTY_TERM);
  const classes = useClasses();
  const parents = useStudentParents(student?.id);
  const create = useCreateDesignation();

  const chosenClass = classes.data?.items.find((c) => c.classId === classId);
  const chosenGrade = designationGradeSchema.safeParse(grade);

  // 학년을 바꿔 고른 반이 맞지 않으면 비운다.
  function changeGrade(next: string) {
    setGrade(next);
    if (chosenClass && !fitsStudent(chosenClass, next)) setClassId("");
  }

  function submit() {
    if (!student || !chosenClass || !chosenGrade.success) return;
    create.mutate(
      {
        studentId: student.id,
        tenantId: chosenClass.tenantId,
        classId,
        grade: chosenGrade.data,
        ...termBody(term),
      },
      {
        onSuccess: ({ id }) => {
          toastSuccess("지정했습니다.");
          navigate(`${PREMIUM_DESIGNATIONS_PATH}/${id}`);
        },
        onError: (error) =>
          toastError(problemDetail(error, "지정하지 못했습니다.")),
      },
    );
  }

  return (
    <section className="space-y-4">
      <AdminPageHeader title="위닝에듀 프리미엄 회원 지정" />
      <StudentPicker
        onPick={(picked) => {
          setStudent(picked);
          changeGrade(picked.grade ?? "");
          // 앞 학생의 연락처와 동의가 남지 않게 비운다.
          setTerm((prev) => ({ ...prev, ...EMPTY_STUDENT_FIELDS }));
        }}
      />
      {student ? (
        <>
          <p className="font-medium">학생: {student.name ?? "이름 없음"}</p>
          {classes.error ? <p role="alert">반을 불러오지 못했습니다.</p> : null}
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="반">
              <Select value={classId} onChange={setClassId}>
                <option value="">반을 선택하세요</option>
                {classes.data?.items
                  .filter((c) => fitsStudent(c, grade))
                  .map((c) => (
                    <option key={c.classId} value={c.classId}>
                      {[c.tenantName, c.groupName, c.className]
                        .filter(Boolean)
                        .join(" ")}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="학년">
              <Select value={grade} onChange={changeGrade}>
                <option value="">학년을 선택하세요</option>
                {designationGradeSchema.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <TermFields
            form={term}
            onChange={(patch) => setTerm((prev) => ({ ...prev, ...patch }))}
            parents={parents.data?.items ?? []}
            parentsFailed={parents.isError}
          />
          <ActionButton
            onClick={submit}
            disabled={
              !chosenClass ||
              !chosenGrade.success ||
              !isTermComplete(term) ||
              create.isPending
            }
          >
            지정
          </ActionButton>
        </>
      ) : null}
    </section>
  );
}
