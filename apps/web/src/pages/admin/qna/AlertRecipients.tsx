import { QNA_ALERT_RECIPIENTS_MAX } from "@winning/shared/qna/admin.js";
import { useState } from "react";
import {
  useQnaAlertRecipients,
  useQnaAlertRecipientsSave,
  useQnaAssignees,
} from "@/pages/admin/qna/api";
import Section from "@/pages/admin/qna/Section";
import { reportSaveError } from "@/pages/admin/qna/useRunAction";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { ActionButton, Toggle } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

const PROFILE_NOTE =
  "받으려면 직원 프로필에 휴대폰 번호와 시간대가 있어야 해요.";

// 새 문의 접수 알림톡(온라인문의 도입 문의, 프리미엄 상담 신청, 이용안내 폼)을 받는 직원 칸(결정 32).
export default function AlertRecipients() {
  const canEdit = useCanEditSection();
  const recipients = useQnaAlertRecipients();
  const candidates = useQnaAssignees(canEdit);
  const save = useQnaAlertRecipientsSave();
  // null 이면 서버 값을 보인다.
  const [draft, setDraft] = useState<string[] | null>(null);

  if (recipients.error) {
    console.error("새 문의 알림 받는 직원 조회 실패", recipients.error);
  }

  const saved = recipients.data?.items ?? [];
  const selected = draft ?? saved.map((item) => item.id);
  const full = selected.length >= QNA_ALERT_RECIPIENTS_MAX;

  function toggle(id: string, checked: boolean) {
    setDraft(checked ? [...selected, id] : selected.filter((v) => v !== id));
  }

  async function submit() {
    if (!recipients.data || save.isPending) return;
    try {
      await save.mutateAsync({
        updatedAt: recipients.data.updatedAt,
        ids: selected,
      });
    } catch (error) {
      reportSaveError(error);
      return;
    }
    toastSuccess("알림 받는 직원을 저장했어요.");
    setDraft(null);
  }

  return (
    <Section title="새 문의 알림 받는 직원">
      <div className="px-5 py-4 text-sm">
        {recipients.isError ? (
          <p>받는 직원을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        ) : canEdit ? (
          <>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {candidates.data?.items.map((item) => (
                <Toggle
                  key={item.id}
                  label={item.name}
                  checked={selected.includes(item.id)}
                  disabled={full && !selected.includes(item.id)}
                  onChange={(checked) => toggle(item.id, checked)}
                />
              ))}
            </div>
            <div className="mt-3">
              <ActionButton
                variant="light"
                onClick={submit}
                disabled={!recipients.data || save.isPending}
              >
                알림 받는 직원 저장
              </ActionButton>
            </div>
          </>
        ) : (
          <p>
            {saved.length > 0
              ? saved.map((item) => item.name).join(", ")
              : "받는 직원이 없어요."}
          </p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">{PROFILE_NOTE}</p>
      </div>
    </Section>
  );
}
