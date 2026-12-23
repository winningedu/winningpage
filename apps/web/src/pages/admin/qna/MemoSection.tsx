import {
  type AdminQnaDetail,
  QNA_MEMO_MAX,
} from "@winning/shared/qna/admin.js";
import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import Section from "@/pages/admin/qna/Section";
import { useRunAction } from "@/pages/admin/qna/useRunAction";
import { ActionButton } from "@/pages/admin/shared/formFields";

interface MemoSectionProps {
  post: AdminQnaDetail;
  canEdit: boolean;
}

export default function MemoSection({ post, canEdit }: MemoSectionProps) {
  const { run, busy } = useRunAction(post.id);
  // null 이면 서버 값을 보인다.
  const [draft, setDraft] = useState<string | null>(null);
  const memo = draft ?? post.adminMemo ?? "";

  async function save() {
    const saved = await run(
      {
        method: "patch",
        path: "memo",
        json: { updatedAt: post.updatedAt, memo: memo.trim() ? memo : null },
      },
      "메모를 저장했어요.",
    );
    if (saved) setDraft(null);
  }

  return (
    <Section title="관리자 메모">
      <div className="px-5 py-4">
        {canEdit ? (
          <>
            <Textarea
              aria-label="관리자 메모"
              placeholder="관리자 메모 (작성자에게 보이지 않아요)"
              value={memo}
              maxLength={QNA_MEMO_MAX}
              rows={3}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="mt-3">
              <ActionButton variant="light" onClick={save} disabled={busy}>
                메모 저장
              </ActionButton>
            </div>
          </>
        ) : (
          <p className="whitespace-pre-wrap text-sm">{post.adminMemo ?? "-"}</p>
        )}
      </div>
    </Section>
  );
}
