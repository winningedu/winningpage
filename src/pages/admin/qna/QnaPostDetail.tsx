import { Paperclip } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router";
import { ApiError } from "@/lib/http/client";
import AnswerSection from "@/pages/admin/qna/AnswerSection";
import { useQnaAttachmentUrl, useQnaDetail } from "@/pages/admin/qna/api";
import MemoSection from "@/pages/admin/qna/MemoSection";
import PostInfo from "@/pages/admin/qna/PostInfo";
import PublicControls from "@/pages/admin/qna/PublicControls";
import { QNA_POSTS_PATH } from "@/pages/admin/qna/paths";
import Section from "@/pages/admin/qna/Section";
import { toastError } from "@/pages/admin/shared/adminToast";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminDetailSkeleton } from "@/pages/admin/shared/skeletons/AdminDetailSkeleton";

function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// 온라인문의 관리 상세. 글을 읽어 오고 칸을 늘어놓는다. 동작은 칸마다 자기 파일에 있다.
export default function QnaPostDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const canEdit = useCanEditSection();
  const query = useQnaDetail(id);
  const attachmentUrl = useQnaAttachmentUrl(id);
  const post = query.data;

  const goList = () =>
    navigate({ pathname: QNA_POSTS_PATH, search: location.search });

  if (query.isPending) {
    return <AdminDetailSkeleton rows={12} label="문의를 불러오는 중입니다." />;
  }

  if (!post) {
    const notFound =
      query.error instanceof ApiError && query.error.status === 404;
    if (!notFound) console.error("온라인문의 상세 조회 실패", query.error);
    return (
      <div className="bg-white p-10 shadow-sm">
        <p className="mb-4 text-sm font-medium">
          {notFound ? "문의를 찾을 수 없어요." : "문의를 불러오지 못했어요."}
        </p>
        <ActionButton variant="light" onClick={goList}>
          목록으로
        </ActionButton>
      </div>
    );
  }

  // 누를 때마다 서명 URL 을 새로 받는다(서버가 내려받기마다 권한을 보고 감사 행을 남긴다).
  async function openAttachment(attId: string) {
    try {
      const { url } = await attachmentUrl.mutateAsync(attId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error("온라인문의 첨부 열기 실패", error);
      toastError("첨부를 열지 못했어요.", "잠시 후 다시 시도해 주세요.");
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-foreground">
          온라인문의 {post.number}
        </h1>
        <ActionButton variant="light" onClick={goList}>
          목록으로
        </ActionButton>
      </div>

      {post.deletedAt && (
        <p className="mb-4 bg-white px-5 py-3 text-sm font-medium text-destructive shadow-sm">
          작성자가 삭제한 글이에요.
        </p>
      )}

      <PostInfo post={post} canEdit={canEdit} />

      <Section title="질문">
        <div className="px-5 py-4">
          <p className="mb-3 font-semibold">{post.title}</p>
          {/* 본문은 일반 텍스트로만 그린다(결정 20). */}
          <p className="whitespace-pre-wrap text-sm">{post.body}</p>
        </div>
        {post.attachments.length > 0 && (
          <ul className="border-t border-border px-5 py-3 text-sm">
            {post.attachments.map((attachment) => (
              <li key={attachment.id} className="flex items-center gap-2 py-1">
                <Paperclip aria-hidden="true" className="size-4" />
                <button
                  type="button"
                  className="underline"
                  disabled={attachmentUrl.isPending}
                  onClick={() => void openAttachment(attachment.id)}
                >
                  {attachment.originalName}
                </button>
                <span className="text-muted-foreground">
                  {fileSize(attachment.byteSize)}
                </span>
                {attachment.detached && (
                  <span className="text-muted-foreground">
                    (작성자가 뺀 첨부)
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {post.original && (
        <Section title="가리기 전 원문 (관리자만 봐요)">
          <div className="px-5 py-4">
            <p className="mb-3 font-semibold">{post.original.title}</p>
            <p className="whitespace-pre-wrap text-sm">{post.original.body}</p>
          </div>
        </Section>
      )}

      <AnswerSection post={post} canEdit={canEdit} />
      <MemoSection post={post} canEdit={canEdit} />
      {canEdit && <PublicControls post={post} />}
    </div>
  );
}
