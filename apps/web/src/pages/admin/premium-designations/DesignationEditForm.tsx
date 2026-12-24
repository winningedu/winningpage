import type { DesignationDetail } from "@winning/shared/premium/designation.js";
import { useState } from "react";
import {
  useStudentParents,
  useUpdateDesignation,
} from "@/pages/admin/premium-designations/api";
import { isVersionConflict } from "@/pages/admin/premium-designations/conflict";
import TermFields from "@/pages/admin/premium-designations/TermFields";
import {
  isTermComplete,
  termBody,
} from "@/pages/admin/premium-designations/term";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { problemDetail } from "@/pages/admin/shared/problemDetail";

interface DesignationEditFormProps {
  // 수정을 누른 때의 값. 그 뒤 다시 읽어도 version 과 입력은 바뀌지 않는다.
  detail: DesignationDetail;
  phone: string;
  onClose: () => void;
}

export default function DesignationEditForm({
  detail,
  phone,
  onClose,
}: DesignationEditFormProps) {
  const [opened] = useState(detail);
  const [form, setForm] = useState({
    startDate: opened.startDate,
    endDate: opened.endDate,
    timeZone: opened.timeZone,
    phone,
    birthDate: opened.birthDate ?? "",
    contractParentId: opened.contractParent?.id ?? "",
    under14Consent: opened.under14Consent,
    parentShareConsent: opened.parentShareConsent,
  });
  const parents = useStudentParents(opened.studentId);
  const update = useUpdateDesignation(opened.id);

  // 저장된 계약 학부모가 지금 승인 목록에 없어도 고른 값이 사라지지 않게 더한다.
  const approved = parents.data?.items ?? [];
  const saved = opened.contractParent;
  const options =
    saved && !approved.some((parent) => parent.id === saved.id)
      ? [...approved, { ...saved, phone: null }]
      : approved;

  function save() {
    update.mutate(
      { version: opened.version, ...termBody(form) },
      {
        onSuccess: () => {
          toastSuccess("저장했습니다.");
          onClose();
        },
        onError: (error) => {
          toastError(problemDetail(error, "저장하지 못했습니다."));
          // 다른 사람이 먼저 바꿨으면 낡은 입력을 버리고 최신 값을 보여 준다.
          if (isVersionConflict(error)) onClose();
        },
      },
    );
  }

  return (
    <div className="space-y-3">
      <TermFields
        form={form}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        parents={options}
        parentsFailed={parents.isError}
        closed={opened.releasedAt !== null}
      />
      <div className="flex gap-2">
        <ActionButton
          onClick={save}
          disabled={!isTermComplete(form) || update.isPending}
        >
          저장
        </ActionButton>
        <ActionButton variant="light" onClick={onClose}>
          취소
        </ActionButton>
      </div>
    </div>
  );
}
