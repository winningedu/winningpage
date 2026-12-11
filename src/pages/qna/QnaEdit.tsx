import { Link, useNavigate, useParams } from "react-router";
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import { useQnaPost, useUpdatePost } from "@/pages/qna/api";
import { clearDraft, readDraft, saveDraft } from "@/pages/qna/draft";
import {
  LOCKED_TEXT,
  qnaErrorMessage,
  REDACTED_TEXT,
  rejectedUploadId,
  submitErrorMessage,
} from "@/pages/qna/errors";
import { authorLabelOf, toUpdateBody, valuesOf } from "@/pages/qna/formValues";
import { ownerAction } from "@/pages/qna/ownerAction";
import QnaPostForm from "@/pages/qna/QnaPostForm";
import type { QnaFormValues } from "@/pages/qna/types";

// 수정(/online-inquiry/:id/edit). 본인 글이고 수정할 수 있을 때만 입력 칸을 그린다(결정 14, 29).
// 작성자 칸은 등록 때 남은 이름과 소속 사본이다. 유형은 바꿀 수 없다.

interface NoticeProps {
  text: string;
  backTo: string;
}

export default function QnaEdit() {
  const { id = "" } = useParams();
  const { userId } = useAuth();
  const postQuery = useQnaPost(id);
  const update = useUpdatePost(id);
  const navigate = useNavigate();
  const viewPath = `/online-inquiry/${id}`;
  const draftKey = `edit:${id}`;

  if (!userId || postQuery.isPending) {
    return <main className="min-h-screen pt-16" aria-busy="true" />;
  }
  const post = postQuery.data;
  if (!post?.own) {
    // 남의 글과 404 는 같은 안내다. 그 밖의 읽기 실패만 오류 문구를 보인다.
    const failed =
      postQuery.isError &&
      !(postQuery.error instanceof ApiError && postQuery.error.status === 404);
    return (
      <Notice
        text={
          failed ? qnaErrorMessage(postQuery.error) : "글을 찾을 수 없어요."
        }
        backTo="/online-inquiry"
      />
    );
  }
  const action = ownerAction(post);
  if (action !== "edit") {
    return (
      <Notice
        text={action === "locked" ? LOCKED_TEXT : REDACTED_TEXT}
        backTo={viewPath}
      />
    );
  }

  function submit(
    values: QnaFormValues,
    dropUpload: (attachmentId: string) => void,
  ) {
    if (!userId) return;
    update.mutate(toUpdateBody(values), {
      onSuccess: () => {
        clearDraft(draftKey);
        navigate(viewPath);
      },
      onError: (error) => {
        const rejected = rejectedUploadId(error);
        if (rejected) dropUpload(rejected);
        if (error instanceof ApiError && error.status === 401) {
          saveDraft(draftKey, userId, values);
          navigate(`/login?redirect=${encodeURIComponent(`${viewPath}/edit`)}`);
        }
      },
    });
  }

  const submitError = submitErrorMessage(update.error);

  return (
    <QnaPostForm
      heading="문의 수정"
      initialValues={readDraft(draftKey, userId) ?? valuesOf(post)}
      authorLabel={authorLabelOf(post.authorName, post.own.authorOrg)}
      accountName={post.authorName}
      kindLocked
      submitLabel="수정 완료"
      submitting={update.isPending}
      submitError={submitError}
      onSubmit={submit}
      onCancel={() => {
        clearDraft(draftKey);
        navigate(viewPath);
      }}
    />
  );
}

function Notice({ text, backTo }: NoticeProps) {
  return (
    <main className="min-h-screen bg-white pt-16 text-ink">
      <div className="mx-auto w-full max-w-[50rem] px-5 py-16 text-center sm:px-8">
        <p className="break-keep text-sm font-bold text-gray-500">{text}</p>
        <Link
          to={backTo}
          className="mt-6 inline-flex h-10 items-center rounded-[0.625rem] border border-line px-5 text-sm font-semibold"
        >
          돌아가기
        </Link>
      </div>
    </main>
  );
}
