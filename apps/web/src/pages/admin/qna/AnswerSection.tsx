import { formatDateTimeDotted } from "@winning/core/time/format.js";
import type {
  AdminQnaDetail,
  QnaAnswerNotice,
} from "@winning/shared/qna/admin.js";
import { QNA_BODY_MAX } from "@winning/shared/qna/posts.js";
import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { useQnaAnswer } from "@/pages/admin/qna/api";
import Section from "@/pages/admin/qna/Section";
import { reportSaveError } from "@/pages/admin/qna/useRunAction";
import { toastSuccess, toastWarning } from "@/pages/admin/shared/adminToast";
import { ActionButton } from "@/pages/admin/shared/formFields";

interface AnswerSectionProps {
  post: AdminQnaDetail;
  canEdit: boolean;
}

// 첫 답변 알림톡 결과 토스트. 받을 정보가 없는 두 경우(프로필 없음, 시간대 없음)는 한 문구로 묶는다.
const ANSWER_NOTICES: Record<QnaAnswerNotice, string> = {
  sent: "답변을 등록했어요. 작성자에게 알림톡을 보내요.",
  failed: "답변을 등록했어요. 알림톡은 보내지 못했어요.",
  no_phone:
    "답변을 등록했어요. 작성자 휴대폰 번호가 없어 알림톡은 보내지 않았어요.",
  no_profile: "답변을 등록했어요. 받을 정보가 없어 알림톡은 보내지 못했어요.",
  no_time_zone: "답변을 등록했어요. 받을 정보가 없어 알림톡은 보내지 못했어요.",
};

function AnswerForm({ post }: { post: AdminQnaDetail }) {
  const answer = useQnaAnswer(post.id);
  const [draft, setDraft] = useState("");

  async function submit() {
    if (answer.isPending) return;
    if (!draft.trim()) {
      toastWarning("답변을 입력해 주세요.");
      return;
    }
    try {
      const saved = await answer.mutateAsync({
        updatedAt: post.updatedAt,
        body: draft,
      });
      setDraft("");
      if (saved.notice === "sent") toastSuccess(ANSWER_NOTICES.sent);
      else toastWarning(ANSWER_NOTICES[saved.notice]);
    } catch (error) {
      reportSaveError(error);
    }
  }

  return (
    <>
      <Textarea
        aria-label="답변"
        placeholder="답변을 입력해 주세요"
        value={draft}
        maxLength={QNA_BODY_MAX}
        rows={6}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="mt-3">
        <ActionButton onClick={submit} disabled={answer.isPending}>
          답변 등록
        </ActionButton>
      </div>
    </>
  );
}

function AnswerBody({ post, canEdit }: AnswerSectionProps) {
  if (post.answer) {
    return (
      <>
        <p className="mb-2 text-xs text-muted-foreground">
          {formatDateTimeDotted(post.answer.answeredAt)}
          {post.answer.answeredByName && ` ${post.answer.answeredByName}`}
        </p>
        <p className="whitespace-pre-wrap text-sm">{post.answer.body}</p>
      </>
    );
  }
  // 답변 수정은 없다. 삭제된 글은 서버도 답변을 받지 않는다.
  if (post.deletedAt || !canEdit) {
    return <p className="text-sm text-muted-foreground">아직 답변이 없어요.</p>;
  }
  return <AnswerForm post={post} />;
}

export default function AnswerSection(props: AnswerSectionProps) {
  return (
    <Section title="답변">
      <div className="px-5 py-4">
        <AnswerBody {...props} />
      </div>
    </Section>
  );
}
