// 고른 학년도의 회차 만들기(ADM-011).

import { useCreateRounds } from "@/pages/admin/premium-designations/api";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { problemDetail } from "@/pages/admin/shared/problemDetail";

interface Props {
  studentId: string;
  schoolYear: number;
}

export default function EnrollmentControls({ studentId, schoolYear }: Props) {
  const createRounds = useCreateRounds(studentId);

  return (
    <ActionButton
      disabled={createRounds.isPending}
      onClick={() =>
        createRounds.mutate(schoolYear, {
          onSuccess: () =>
            toastSuccess("회차를 만들었습니다 (이미 있는 회차는 건너뜀)"),
          onError: (e) =>
            toastError(problemDetail(e, "회차를 만들지 못했습니다.")),
        })
      }
    >
      회차 항목 만들기
    </ActionButton>
  );
}
