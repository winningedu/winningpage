import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toastWarning } from "@/pages/admin/shared/adminToast";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { ActionButton } from "@/pages/admin/shared/formFields";
import type { AdminQnaDetail } from "../../../../shared/qna/admin.js";
import { QNA_BODY_MAX, QNA_TITLE_MAX } from "../../../../shared/qna/posts.js";
import Section from "./Section";
import { useRunAction } from "./useRunAction";

interface RedactDraft {
  title: string;
  body: string;
}

const HIDE_NOTICE =
  "공개 글에 개인정보가 보이면 비공개로 바꿔요. 누가 언제 바꿨는지 기록해요.";
const REDACT_NOTICE =
  "본문의 연락처 같은 개인정보를 가려서 다시 올려요. 원문은 기록으로만 남아요.";

// 비공개 전환과 해제(약관 임시조치 해제, 잘못 숨긴 글 되돌리기), 개인정보 가리기. 수정 권한일 때만 그린다.
export default function PublicControls({ post }: { post: AdminQnaDetail }) {
  const { run, busy } = useRunAction(post.id);
  const [redact, setRedact] = useState<RedactDraft | null>(null);
  const updatedAt = post.updatedAt;

  async function saveRedact() {
    if (!redact) return;
    if (!redact.title.trim() || !redact.body.trim()) {
      toastWarning("제목과 본문을 입력해 주세요.");
      return;
    }
    const ok = await confirmAdmin({
      title: "가린 내용으로 바꿀까요?",
      description:
        "공개 화면에는 가린 제목과 본문만 보이고, 원문은 관리자만 볼 수 있어요. 가린 뒤에는 작성자가 글을 수정할 수 없어요.",
      confirmLabel: "바꾸기",
    });
    if (!ok) return;
    const saved = await run(
      {
        method: "post",
        path: "redact",
        json: { updatedAt, title: redact.title, body: redact.body },
      },
      "개인정보를 가렸어요.",
    );
    if (saved) setRedact(null);
  }

  return (
    <Section title="공개 관리">
      <div className="space-y-4 px-5 py-4">
        <div>
          <p className="mb-2 text-sm text-muted-foreground">{HIDE_NOTICE}</p>
          {post.hiddenAt ? (
            <ActionButton
              variant="light"
              disabled={busy}
              onClick={async () => {
                const ok = await confirmAdmin({
                  title: "이 글을 다시 공개할까요?",
                  description: "해제하면 공개 목록에 다시 보여요.",
                  confirmLabel: "공개",
                });
                if (!ok) return;
                void run(
                  { method: "post", path: "unhide", json: { updatedAt } },
                  "비공개를 해제했어요.",
                );
              }}
            >
              비공개 해제
            </ActionButton>
          ) : (
            <ActionButton
              variant="light"
              disabled={busy}
              onClick={async () => {
                const ok = await confirmAdmin({
                  title: "이 글을 비공개로 전환할까요?",
                  description:
                    "전환하면 작성자와 관리자만 볼 수 있어요. 비공개 해제로 되돌릴 수 있어요.",
                  confirmLabel: "전환",
                });
                if (!ok) return;
                void run(
                  { method: "post", path: "hide", json: { updatedAt } },
                  "비공개로 전환했어요.",
                );
              }}
            >
              비공개로 전환
            </ActionButton>
          )}
        </div>

        {redact ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{REDACT_NOTICE}</p>
            <Input
              aria-label="가린 제목"
              value={redact.title}
              maxLength={QNA_TITLE_MAX}
              onChange={(event) =>
                setRedact({ ...redact, title: event.target.value })
              }
            />
            <Textarea
              aria-label="가린 본문"
              value={redact.body}
              maxLength={QNA_BODY_MAX}
              rows={6}
              onChange={(event) =>
                setRedact({ ...redact, body: event.target.value })
              }
            />
            <div className="flex gap-2">
              <ActionButton onClick={saveRedact} disabled={busy}>
                가린 내용 저장
              </ActionButton>
              <ActionButton variant="light" onClick={() => setRedact(null)}>
                취소
              </ActionButton>
            </div>
          </div>
        ) : (
          <ActionButton
            variant="light"
            onClick={() => setRedact({ title: post.title, body: post.body })}
          >
            개인정보 가리기
          </ActionButton>
        )}
      </div>
    </Section>
  );
}
