// W16b 신규 계정 발급. 담임교사용은 교사 정보에 있고 계정이 없는 선생님을 골라 발급하고(교 #129),
// 학교 전체 관리자용은 이름과 전화번호(필수)로 발급한다(결정 9). 발급 뒤에는 안내 파일을 한 번 내려받는다.

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type IssueRequest,
  issueResponseSchema,
} from "@winning/shared/console/teachers/issue.js";
import { unissuedResponseSchema } from "@winning/shared/console/teachers/unissued.js";
import { useState } from "react";
import { api } from "@/lib/http/client";
import FilterSelect from "@/pages/console/FilterSelect";
import Notice from "@/pages/console/Notice";
import { ADMIN_ROLE_LABEL, homeroomRoleLabel } from "@/pages/console/roleLabel";
import TextField from "@/pages/console/TextField";
import IssuedPanel from "@/pages/console/teachers/IssuedPanel";
import { classText, failureMessage } from "@/pages/console/teachers/roster";
import TeacherDialog, {
  CancelButton,
  ConfirmButton,
  DialogFooter,
} from "@/pages/console/teachers/TeacherDialog";
import type { IssuedRow } from "@/pages/console/teachers/types";
import { useGradeLabel, useIsPremium } from "@/pages/console/useConsoleMe";

interface IssueDialogProps {
  /** W14 행의 발급 버튼에서 열면 그 선생님을 미리 고른다. */
  teacherId?: string;
  onIssued: () => void;
  onClose: () => void;
}

const UNISSUED_KEY = ["console", "teachers", "unissued"] as const;
const FAILED_MESSAGE = "계정을 발급하지 못했어요. 잠시 뒤 다시 시도해 주세요";

export default function IssueDialog({
  teacherId = "",
  onIssued,
  onClose,
}: IssueDialogProps) {
  const gradeLabel = useGradeLabel();
  const homeroomLabel = homeroomRoleLabel(useIsPremium());
  const kinds = [
    { value: "homeroom", label: `${homeroomLabel}용` },
    { value: "admin", label: `${ADMIN_ROLE_LABEL}용` },
  ];
  const [kind, setKind] = useState("homeroom");
  const [picked, setPicked] = useState(teacherId);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedRow[] | null>(null);

  const unissued = useQuery({
    queryKey: UNISSUED_KEY,
    queryFn: async ({ signal }) =>
      (
        await api
          .get("console/teachers/unissued", { signal })
          .json(unissuedResponseSchema)
      ).items,
    retry: false,
  });
  const admin = kind === "admin";
  const teacher = unissued.data?.find((t) => t.id === picked);
  const ready = admin ? name.trim() !== "" && phone.trim() !== "" : !!teacher;

  const issue = useMutation({
    mutationFn: (body: IssueRequest) =>
      api
        .post("console/teachers/issue", { json: body })
        .json(issueResponseSchema),
    onMutate: () => setError(null),
    onSuccess: ({ loginId, tempPassword }) => {
      if (!tempPassword) {
        setError(FAILED_MESSAGE);
        return;
      }
      const first = teacher?.classes[0];
      setIssued([
        {
          name: admin ? name.trim() : (teacher?.name ?? ""),
          phoneLast4: (admin ? phone : (teacher?.phoneLast4 ?? ""))
            .replace(/\D/g, "")
            .slice(-4),
          grade: first ? gradeLabel(first.grade) : "",
          className: first ? `${first.name}반` : "",
          loginId,
          tempPassword,
        },
      ]);
      onIssued();
    },
    onError: (e) => setError(failureMessage(e, FAILED_MESSAGE)),
  });

  const submit = () =>
    issue.mutate(
      admin
        ? { role: "school_admin", name: name.trim(), phone: phone.trim() }
        : { teacherId: picked },
    );

  if (issued) {
    return (
      <TeacherDialog title="발급을 마쳤어요" onClose={onClose}>
        <IssuedPanel rows={issued} onClose={onClose} />
      </TeacherDialog>
    );
  }

  return (
    <TeacherDialog title="신규 계정 발급" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <FilterSelect
          variant="stacked"
          label="계정 종류"
          value={kind}
          options={kinds}
          onChange={(value) => {
            setKind(value);
            setError(null);
          }}
        />
        {admin ? (
          <>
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
          </>
        ) : (
          <FilterSelect
            variant="stacked"
            label="선생님"
            value={picked}
            disabled={!unissued.data}
            options={[
              { value: "", label: "선택" },
              ...(unissued.data ?? []).map((t) => ({
                value: t.id,
                label: `${t.name}${t.classes[0] ? ` (${classText(t.classes[0], gradeLabel)})` : ""} 뒷번호 ${t.phoneLast4}`,
              })),
            ]}
            onChange={setPicked}
          />
        )}
        <Notice tone="Info">
          {admin
            ? "전화번호는 비밀번호 찾기 때 본인 확인에 쓰여요"
            : "선생님 정보에 등록됐고 계정이 없는 선생님만 고를 수 있어요"}
        </Notice>
        {unissued.isError && !admin && (
          <Notice tone="Danger">
            선생님 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
          </Notice>
        )}
        {error && <Notice tone="Danger">{error}</Notice>}
      </div>
      <DialogFooter>
        <CancelButton onClick={onClose} />
        <ConfirmButton disabled={!ready || issue.isPending} onClick={submit}>
          발급
        </ConfirmButton>
      </DialogFooter>
    </TeacherDialog>
  );
}
