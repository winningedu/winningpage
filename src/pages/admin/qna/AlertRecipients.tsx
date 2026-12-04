import { useQnaAlertRecipients } from "./api";
import Section from "./Section";

const PROFILE_NOTE =
  "받으려면 직원 프로필에 휴대폰 번호와 시간대가 있어야 해요.";

// 새 문의 접수 알림톡(온라인문의 도입 문의, 프리미엄 상담 신청, 이용안내 폼)을 받는 직원 칸(결정 32).
export default function AlertRecipients() {
  const recipients = useQnaAlertRecipients();

  if (recipients.error) {
    console.error("새 문의 알림 받는 직원 조회 실패", recipients.error);
  }

  const names = recipients.data?.items.map((item) => item.name) ?? [];

  return (
    <Section title="새 문의 알림 받는 직원">
      <div className="px-5 py-4 text-sm">
        {recipients.isError ? (
          <p>받는 직원을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        ) : (
          <p>{names.length > 0 ? names.join(", ") : "받는 직원이 없어요."}</p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">{PROFILE_NOTE}</p>
      </div>
    </Section>
  );
}
