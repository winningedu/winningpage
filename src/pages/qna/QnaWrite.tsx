import { useNavigate } from "react-router";
import { useAuth } from "@/context/AuthProvider";
import { useToast } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import { useCreatePost, useQnaAuthor } from "@/pages/qna/api";
import { clearDraft, readDraft, saveDraft } from "@/pages/qna/draft";
import {
  qnaErrorMessage,
  rejectedUploadId,
  submitErrorMessage,
} from "@/pages/qna/errors";
import {
  authorLabelOf,
  emptyValues,
  toCreateBody,
} from "@/pages/qna/formValues";
import QnaPostForm from "@/pages/qna/QnaPostForm";
import type { QnaFormValues } from "@/pages/qna/types";

// 글쓰기(/online-inquiry/write). 이름과 소속은 서버가 프로필에서 채우고(결정 11), 화면은 미리 보여 준다.
// 소속은 서버가 정한 값을 그대로 쓴다(기관 이름, 기본 소속이거나 없으면 학교 이름, 둘 다 없으면 이름만).

const DRAFT = "write";
const LIST_PATH = "/online-inquiry";
const SELF_PATH = "/online-inquiry/write";

export default function QnaWrite() {
  const { userId } = useAuth();
  const author = useQnaAuthor(Boolean(userId));
  const create = useCreatePost();
  const navigate = useNavigate();
  const toast = useToast();

  if (!userId || author.isPending) {
    return <main className="min-h-screen pt-16" aria-busy="true" />;
  }
  if (author.isError) {
    return (
      <main className="min-h-screen pt-16">
        <p className="py-24 text-center text-sm font-bold text-gray-400">
          {qnaErrorMessage(author.error)}
        </p>
      </main>
    );
  }

  const { name, org } = author.data;

  function submit(
    values: QnaFormValues,
    dropUpload: (attachmentId: string) => void,
  ) {
    if (!userId) return;
    create.mutate(toCreateBody(values), {
      onSuccess: () => {
        clearDraft(DRAFT);
        toast.success(
          "문의가 등록됐어요. 답변이 등록되면 알림톡으로 알려 드려요.",
        );
        navigate(LIST_PATH);
      },
      onError: (error) => {
        const rejected = rejectedUploadId(error);
        if (rejected) dropUpload(rejected);
        if (error instanceof ApiError && error.status === 401) {
          saveDraft(DRAFT, userId, values);
          navigate(`/login?redirect=${encodeURIComponent(SELF_PATH)}`);
        }
      },
    });
  }

  const submitError = submitErrorMessage(create.error);

  // 폼은 처음 그릴 때만 initialValues 를 읽는다. 세션이 준비된 뒤에 그리므로 회원 판별이 맞다.
  return (
    <QnaPostForm
      heading="문의 글쓰기"
      initialValues={readDraft(DRAFT, userId) ?? emptyValues()}
      authorLabel={authorLabelOf(name, org)}
      accountName={name}
      kindLocked={false}
      submitLabel="문의 등록"
      submitting={create.isPending}
      submitError={submitError}
      onSubmit={submit}
      onCancel={() => {
        clearDraft(DRAFT);
        navigate(LIST_PATH);
      }}
    />
  );
}
