import type { AdminQnaDetail } from "@winning/shared/qna/admin.js";
import { useRunAction } from "@/pages/admin/qna/useRunAction";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { ActionButton } from "@/pages/admin/shared/formFields";

// 미게시와 다시 게시(결정 34). 공개 게시판에서만 빠지고 작성자는 계속 본다. 약관 임시조치와 잘못 내린 글 되돌리기에도 쓴다. 수정 권한일 때만 그린다.
export default function UnpublishButton({ post }: { post: AdminQnaDetail }) {
  const { run, busy } = useRunAction(post.id);
  const updatedAt = post.updatedAt;

  async function unpublish() {
    const ok = await confirmAdmin({
      title: "이 글을 미게시로 바꿀까요?",
      description:
        "미게시하면 공개 게시판에서 사라지고 작성자 본인에게만 보여요. 다시 게시로 되돌릴 수 있고, 누가 언제 바꿨는지 기록해요.",
      confirmLabel: "미게시하기",
    });
    if (!ok) return;
    void run(
      { method: "post", path: "hide", json: { updatedAt } },
      "미게시로 바꿨어요.",
    );
  }

  async function republish() {
    const ok = await confirmAdmin({
      title: "이 글을 다시 게시할까요?",
      description: "다시 게시하면 공개 목록에 다시 보여요.",
      confirmLabel: "게시하기",
    });
    if (!ok) return;
    void run(
      { method: "post", path: "unhide", json: { updatedAt } },
      "다시 게시했어요.",
    );
  }

  return (
    <ActionButton
      variant="light"
      disabled={busy}
      onClick={post.hiddenAt ? republish : unpublish}
    >
      {post.hiddenAt ? "다시 게시" : "미게시"}
    </ActionButton>
  );
}
