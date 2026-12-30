// 고른 학년도의 회차 만들기와 옵션 등록, 해제(ADM-009, ADM-011).

import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import type { PremiumMaterialSummary } from "@winning/shared/premium/rounds.js";
import {
  useCreateRounds,
  useSetOption,
} from "@/pages/admin/premium-designations/api";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { problemDetail } from "@/pages/admin/shared/problemDetail";

interface Props {
  studentId: string;
  summary: PremiumMaterialSummary;
}

const OPTIONS = PREMIUM_ITEMS.filter((entry) => entry.kind === "옵션");

export default function EnrollmentControls({ studentId, summary }: Props) {
  const createRounds = useCreateRounds(studentId);
  const setOption = useSetOption(studentId);
  const { schoolYear } = summary;

  async function toggleOption(
    item: (typeof OPTIONS)[number]["item"],
    name: string,
    registered: boolean,
  ) {
    if (
      registered &&
      !(await confirmAdmin({
        title: `${name} 신청을 해제하시겠습니까?`,
        confirmLabel: "해제",
        destructive: true,
      }))
    ) {
      return;
    }
    setOption.mutate(
      { schoolYear, item, status: registered ? "해제" : "등록" },
      {
        onError: (e) =>
          toastError(problemDetail(e, "옵션 신청을 바꾸지 못했습니다.")),
      },
    );
  }

  return (
    <div className="space-y-2">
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
        {`${schoolYear}학년도 회차 항목 만들기`}
      </ActionButton>
      <fieldset className="flex flex-wrap gap-2 rounded-sm border p-3">
        <legend className="font-medium">옵션 신청</legend>
        {OPTIONS.map(({ item, name }) => {
          const registered = summary.items.some(
            (entry) =>
              entry.item === item && entry.rounds[0]?.status === "등록",
          );
          return (
            <ActionButton
              key={item}
              variant={registered ? "danger" : "light"}
              disabled={setOption.isPending}
              onClick={() => toggleOption(item, name, registered)}
            >
              {`${name} 신청 ${registered ? "해제" : "등록"}`}
            </ActionButton>
          );
        })}
      </fieldset>
    </div>
  );
}
