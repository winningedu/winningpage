import { ChevronLeft, Lock, Paperclip } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AlertDialogContentBox } from "@/components/DialogContentBox";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { site } from "@/config/site";
import { useToast } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import { formatDate } from "@/lib/time/format";
import type { QnaPostDetail } from "../../../shared/qna/posts.js";
import { useAttachmentUrl, useDeletePost, useQnaPost } from "./api";
import { LOCKED_TEXT, qnaErrorMessage, REDACTED_TEXT } from "./errors";
import { KIND_LABEL, SECRET_SCOPE, STATUS_LABEL } from "./labels";

// 글 보기(/online-inquiry/:id). 본문과 답변은 일반 텍스트로만 그린다(결정 20, 줄바꿈은 whitespace-pre-wrap).
// 작성자는 답변 전이고 상태가 답변대기(도입은 접수)일 때만 수정, 삭제한다(결정 14). 가린 글은 삭제만(결정 29).

type Attachment = NonNullable<QnaPostDetail["attachments"]>[number];

type OwnerAction = "edit" | "deleteOnly" | "locked";

const LIST_PATH = "/online-inquiry";

const OPEN_STATUSES: readonly string[] = ["waiting", "received"];

function ownerAction(post: QnaPostDetail): OwnerAction {
  if (post.answer !== null || !OPEN_STATUSES.includes(post.status))
    return "locked";
  return post.own?.redacted ? "deleteOnly" : "edit";
}

export default function QnaPostView() {
  const { id = "" } = useParams();
  const postQuery = useQnaPost(id);

  if (postQuery.isPending) return <ViewShell />;
  if (postQuery.isError) {
    const notFound =
      postQuery.error instanceof ApiError && postQuery.error.status === 404;
    return (
      <ViewShell>
        <p className="py-16 text-center text-sm font-bold text-gray-400">
          {notFound ? "글을 찾을 수 없어요." : qnaErrorMessage(postQuery.error)}
        </p>
      </ViewShell>
    );
  }
  return (
    <ViewShell>
      <PostBody post={postQuery.data} />
    </ViewShell>
  );
}

interface ViewShellProps {
  children?: ReactNode;
}

function ViewShell({ children }: ViewShellProps) {
  return (
    <main className="min-h-screen bg-white pt-16 text-ink">
      <div className="mx-auto w-full max-w-content px-5 pb-20 pt-10 sm:px-8 sm:pt-14">
        <Link
          to={LIST_PATH}
          className="inline-flex items-center gap-1 text-sm font-semibold text-ink-sub hover:text-primary"
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          목록으로
        </Link>
        {children}
      </div>
    </main>
  );
}

interface PostBodyProps {
  post: QnaPostDetail;
}

function PostBody({ post }: PostBodyProps) {
  return (
    <article className="mt-6 border-t-2 border-ink">
      <header className="border-b border-line py-5">
        <p className="text-sm text-ink-sub">{formatDate(post.createdAt)}</p>
        <h1 className="mt-2 flex items-start gap-2 break-keep text-xl font-bold sm:text-2xl">
          {post.isSecret ? (
            <Lock
              role="img"
              aria-label="비밀글"
              className="mt-1 h-5 w-5 shrink-0 text-ink-sub"
            />
          ) : null}
          {post.title}
        </h1>
        <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-sub">
          <span>{KIND_LABEL[post.kind]}</span>
          <span>{post.authorName}</span>
          <span className="font-semibold text-primary">
            {STATUS_LABEL[post.status]}
          </span>
        </p>
        {post.isMine && post.isSecret ? (
          <p className="mt-3 inline-block rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-ink-sub">
            비밀글: {SECRET_SCOPE}
          </p>
        ) : null}
      </header>

      <p className="whitespace-pre-wrap break-words py-6 text-base leading-relaxed">
        {post.body}
      </p>

      {post.attachments && post.attachments.length > 0 ? (
        <AttachmentList attachments={post.attachments} secret={post.isSecret} />
      ) : null}

      <section aria-label="답변" className="mt-6 rounded-2xl bg-gray-50 p-5">
        {post.answer ? (
          <>
            <h2 className="text-base font-bold">답변</h2>
            <p className="mt-1 text-sm text-ink-sub">
              {site.brandName} 고객센터, {formatDate(post.answer.answeredAt)}
            </p>
            <p className="mt-3 whitespace-pre-wrap break-words leading-relaxed">
              {post.answer.body}
            </p>
          </>
        ) : (
          <p className="text-sm text-ink-sub">
            아직 답변이 없어요. 답변이 등록되면 알림톡으로 알려 드려요.
          </p>
        )}
      </section>

      {post.own ? <OwnerActions post={post} /> : null}
    </article>
  );
}

interface AttachmentListProps {
  attachments: Attachment[];
  secret: boolean;
}

function AttachmentList({ attachments, secret }: AttachmentListProps) {
  const download = useAttachmentUrl();
  const toast = useToast();

  // 누를 때마다 짧은 서명 URL 을 새로 받는다(결정 20 내려받기마다 권한 확인).
  function open(attachmentId: string) {
    download.mutate(attachmentId, {
      onSuccess: ({ url }) => {
        const link = document.createElement("a");
        link.href = url;
        link.rel = "noopener";
        link.click();
      },
      onError: (error) => toast.error(qnaErrorMessage(error)),
    });
  }

  return (
    <section aria-label="첨부" className="border-t border-line py-4">
      <h2 className="text-sm font-bold">첨부</h2>
      <ul className="mt-2 flex flex-col gap-1.5">
        {attachments.map((attachment) => (
          <li key={attachment.id}>
            <button
              type="button"
              onClick={() => open(attachment.id)}
              disabled={download.isPending}
              className="inline-flex items-center gap-1.5 break-all text-left text-sm text-primary underline"
            >
              <Paperclip aria-hidden="true" className="h-4 w-4 shrink-0" />
              {attachment.originalName}
            </button>
          </li>
        ))}
      </ul>
      {secret ? (
        <p className="mt-2 text-xs text-ink-sub">
          작성자와 관리자만 내려받을 수 있어요. 내려받을 때마다 권한을 확인해요.
        </p>
      ) : null}
    </section>
  );
}

function OwnerActions({ post }: PostBodyProps) {
  const action = ownerAction(post);
  const navigate = useNavigate();
  const toast = useToast();
  const remove = useDeletePost(post.id);
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (action === "locked") {
    return (
      <p className="mt-6 break-keep text-sm text-ink-sub">{LOCKED_TEXT}</p>
    );
  }

  function confirmDelete() {
    remove.mutate(undefined, {
      onSuccess: () => navigate(LIST_PATH),
      onError: (error) => {
        setConfirmOpen(false);
        toast.error(qnaErrorMessage(error));
      },
    });
  }

  return (
    <div className="mt-6 flex flex-col gap-3">
      {action === "deleteOnly" ? (
        <p className="break-keep text-sm text-ink-sub">{REDACTED_TEXT}</p>
      ) : null}
      <div className="flex justify-end gap-2">
        {action === "edit" ? (
          <Link
            to={`/online-inquiry/${post.id}/edit`}
            className="flex h-10 items-center rounded-[0.625rem] border border-line px-5 text-sm font-semibold"
          >
            수정
          </Link>
        ) : null}
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="h-10 rounded-[0.625rem] border border-line px-5 text-sm font-semibold text-red-600"
        >
          삭제
        </button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContentBox>
          <AlertDialogHeader>
            <AlertDialogTitle>문의를 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              삭제하면 되돌릴 수 없어요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={remove.isPending}
              className="h-10 rounded-[0.625rem] bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              삭제
            </button>
          </AlertDialogFooter>
        </AlertDialogContentBox>
      </AlertDialog>
    </div>
  );
}
