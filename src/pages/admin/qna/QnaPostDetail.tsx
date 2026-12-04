import { Paperclip } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/http/client";
import { formatDateTime } from "@/lib/time/format";
import {
  toastError,
  toastSuccess,
  toastWarning,
} from "@/pages/admin/shared/adminToast";
import { ActionButton, Field, Select } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminDetailSkeleton } from "@/pages/admin/shared/skeletons/AdminDetailSkeleton";
import {
  type AdminQnaDetail,
  QNA_ADMIN_ERROR,
  QNA_MEMO_MAX,
  type QnaAnswerNotice,
} from "../../../../shared/qna/admin.js";
import {
  QNA_BODY_MAX,
  QNA_INTRO_STATUSES,
  QNA_TITLE_MAX,
} from "../../../../shared/qna/posts.js";
import {
  type QnaAction,
  useQnaAction,
  useQnaAnswer,
  useQnaAssignees,
  useQnaAttachmentUrl,
  useQnaDetail,
} from "./api";
import { KIND_LABELS, ORG_TYPE_LABELS, STATUS_LABELS } from "./labels";
import { QNA_POSTS_PATH } from "./paths";

interface RedactDraft {
  title: string;
  body: string;
}

// 첫 답변 알림톡 결과 토스트. 받을 정보가 없는 두 경우는 한 문구로 묶는다(검토 12 N5).
const ANSWER_NOTICES: Record<QnaAnswerNotice, string> = {
  sent: "답변을 등록했어요. 작성자에게 알림톡을 보내요.",
  failed: "답변을 등록했어요. 알림톡은 보내지 못했어요.",
  no_phone:
    "답변을 등록했어요. 작성자 휴대폰 번호가 없어 알림톡은 보내지 않았어요.",
  no_profile: "답변을 등록했어요. 받을 정보가 없어 알림톡은 보내지 못했어요.",
  no_time_zone: "답변을 등록했어요. 받을 정보가 없어 알림톡은 보내지 못했어요.",
};

const HIDE_NOTICE =
  "공개 글에 개인정보가 보이면 비공개로 바꿔요. 누가 언제 바꿨는지 기록해요.";
const REDACT_NOTICE =
  "본문의 연락처 같은 개인정보를 가려서 다시 올려요. 원문은 기록으로만 남아요.";

const SECTION = "mb-6 bg-white shadow-sm";
const SECTION_TITLE =
  "border-b border-border bg-muted px-5 py-3 text-sm font-semibold";

function reportSaveError(error: unknown) {
  if (error instanceof ApiError && error.code === QNA_ADMIN_ERROR.STALE) {
    toastWarning("다른 관리자가 먼저 바꿨어요. 최신 내용을 다시 불러왔어요.");
    return;
  }
  console.error("온라인문의 저장 실패", error);
  toastError("저장하지 못했어요.", "잠시 후 다시 시도해 주세요.");
}

function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] border-b border-border last:border-b-0">
      <div className="bg-muted px-5 py-3 text-sm font-semibold">{label}</div>
      <div className="px-5 py-3 text-sm">{children}</div>
    </div>
  );
}

function flagsOf(post: AdminQnaDetail): string[] {
  return [
    post.isSecret && "비밀글",
    post.hiddenAt && "숨김",
    post.redactedAt && "가림",
    post.deletedAt && "삭제",
  ].filter((flag): flag is string => Boolean(flag));
}

export default function QnaPostDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const canEdit = useCanEditSection();
  const query = useQnaDetail(id);
  const post = query.data;
  const isIntro = post?.kind === "intro";
  const assignees = useQnaAssignees(isIntro);
  const answer = useQnaAnswer(id);
  const action = useQnaAction(id);
  const attachmentUrl = useQnaAttachmentUrl(id);
  const [answerDraft, setAnswerDraft] = useState("");
  // null 이면 서버 값을 보인다.
  const [memoDraft, setMemoDraft] = useState<string | null>(null);
  const [redact, setRedact] = useState<RedactDraft | null>(null);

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

  const version = post.updatedAt;
  const busy = answer.isPending || action.isPending;

  async function run(next: QnaAction, done: string): Promise<boolean> {
    if (busy) return false;
    try {
      await action.mutateAsync(next);
    } catch (error) {
      reportSaveError(error);
      return false;
    }
    toastSuccess(done);
    return true;
  }

  async function submitAnswer() {
    if (busy) return;
    if (!answerDraft.trim()) {
      toastWarning("답변을 입력해 주세요.");
      return;
    }
    try {
      const saved = await answer.mutateAsync({
        updatedAt: version,
        body: answerDraft,
      });
      setAnswerDraft("");
      if (saved.notice === "sent") toastSuccess(ANSWER_NOTICES.sent);
      else toastWarning(ANSWER_NOTICES[saved.notice]);
    } catch (error) {
      reportSaveError(error);
    }
  }

  async function saveMemo() {
    const memo = memoDraft ?? post?.adminMemo ?? "";
    const saved = await run(
      {
        method: "patch",
        path: "memo",
        json: { updatedAt: version, memo: memo.trim() ? memo : null },
      },
      "메모를 저장했어요.",
    );
    if (saved) setMemoDraft(null);
  }

  async function saveRedact() {
    if (!redact) return;
    if (!redact.title.trim() || !redact.body.trim()) {
      toastWarning("제목과 본문을 입력해 주세요.");
      return;
    }
    const saved = await run(
      {
        method: "post",
        path: "redact",
        json: { updatedAt: version, title: redact.title, body: redact.body },
      },
      "개인정보를 가렸어요.",
    );
    if (saved) setRedact(null);
  }

  async function openAttachment(attId: string) {
    try {
      const { url } = await attachmentUrl.mutateAsync(attId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error("온라인문의 첨부 열기 실패", error);
      toastError("첨부를 열지 못했어요.", "잠시 후 다시 시도해 주세요.");
    }
  }

  const assigneeName =
    assignees.data?.items.find((item) => item.id === post.assigneeId)?.name ??
    (post.assigneeId ? "알 수 없는 관리자" : "-");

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

      <div className={SECTION}>
        <div className={SECTION_TITLE}>문의 정보</div>
        <Row label="유형">{KIND_LABELS[post.kind]}</Row>
        <Row label="상태">
          {isIntro && canEdit ? (
            // 상태 선택은 도입 문의만(Q7, 결정 27). 이용 문의와 기타는 답변을 따른다.
            <div className="w-40">
              <Field label="상태">
                <Select
                  value={post.status}
                  onChange={(status) =>
                    void run(
                      {
                        method: "patch",
                        path: "status",
                        json: { updatedAt: version, status },
                      },
                      "상태를 바꿨어요.",
                    )
                  }
                >
                  {QNA_INTRO_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : (
            <span>{STATUS_LABELS[post.status]}</span>
          )}
        </Row>
        <Row label="작성자">
          {`${post.authorName}${post.authorOrg ? ` (${post.authorOrg})` : ""}`}
        </Row>
        <Row label="등록일">{formatDateTime(post.createdAt)}</Row>
        <Row label="표시">
          <span className="flex flex-wrap gap-2">
            {flagsOf(post).map((flag) => (
              <span key={flag} className="rounded-sm bg-muted px-2 py-0.5">
                {flag}
              </span>
            ))}
            {flagsOf(post).length === 0 && "-"}
          </span>
        </Row>
        {post.intro && (
          <>
            <Row label="기관명">{post.intro.orgName}</Row>
            <Row label="기관 유형">{ORG_TYPE_LABELS[post.intro.orgType]}</Row>
            <Row label="기관 담당자">{post.intro.contactName}</Row>
            <Row label="예상 이용 인원">
              {`${post.intro.expectedUsers.toLocaleString()}명`}
            </Row>
            <Row label="담당자">
              {canEdit ? (
                <div className="w-48">
                  <Field label="담당자">
                    <Select
                      value={post.assigneeId ?? ""}
                      onChange={(value) =>
                        void run(
                          {
                            method: "patch",
                            path: "assignee",
                            json: {
                              updatedAt: version,
                              assigneeId: value || null,
                            },
                          },
                          "담당자를 바꿨어요.",
                        )
                      }
                    >
                      <option value="">지정 안 함</option>
                      {assignees.data?.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              ) : (
                assigneeName
              )}
            </Row>
          </>
        )}
      </div>

      <div className={SECTION}>
        <div className={SECTION_TITLE}>질문</div>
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
      </div>

      {post.original && (
        <div className={SECTION}>
          <div className={SECTION_TITLE}>가리기 전 원문 (관리자만 봐요)</div>
          <div className="px-5 py-4">
            <p className="mb-3 font-semibold">{post.original.title}</p>
            <p className="whitespace-pre-wrap text-sm">{post.original.body}</p>
          </div>
        </div>
      )}

      <div className={SECTION}>
        <div className={SECTION_TITLE}>답변</div>
        <div className="px-5 py-4">
          {post.answer ? (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                {formatDateTime(post.answer.answeredAt)}
                {post.answer.answeredByName && ` ${post.answer.answeredByName}`}
              </p>
              <p className="whitespace-pre-wrap text-sm">{post.answer.body}</p>
            </>
          ) : post.deletedAt || !canEdit ? (
            <p className="text-sm text-muted-foreground">아직 답변이 없어요.</p>
          ) : (
            <>
              <Textarea
                aria-label="답변"
                placeholder="답변을 입력해 주세요"
                value={answerDraft}
                maxLength={QNA_BODY_MAX}
                rows={6}
                onChange={(event) => setAnswerDraft(event.target.value)}
              />
              <div className="mt-3">
                <ActionButton onClick={submitAnswer} disabled={busy}>
                  답변 등록
                </ActionButton>
              </div>
            </>
          )}
        </div>
      </div>

      <div className={SECTION}>
        <div className={SECTION_TITLE}>관리자 메모</div>
        <div className="px-5 py-4">
          {canEdit ? (
            <>
              <Textarea
                aria-label="관리자 메모"
                placeholder="관리자 메모 (작성자에게 보이지 않아요)"
                value={memoDraft ?? post.adminMemo ?? ""}
                maxLength={QNA_MEMO_MAX}
                rows={3}
                onChange={(event) => setMemoDraft(event.target.value)}
              />
              <div className="mt-3">
                <ActionButton
                  variant="light"
                  onClick={saveMemo}
                  disabled={busy}
                >
                  메모 저장
                </ActionButton>
              </div>
            </>
          ) : (
            <p className="whitespace-pre-wrap text-sm">
              {post.adminMemo ?? "-"}
            </p>
          )}
        </div>
      </div>

      {canEdit && (
        <div className={SECTION}>
          <div className={SECTION_TITLE}>공개 관리</div>
          <div className="space-y-4 px-5 py-4">
            <div>
              <p className="mb-2 text-sm text-muted-foreground">
                {HIDE_NOTICE}
              </p>
              {post.hiddenAt ? (
                <ActionButton
                  variant="light"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      {
                        method: "post",
                        path: "unhide",
                        json: { updatedAt: version },
                      },
                      "비공개를 해제했어요.",
                    )
                  }
                >
                  비공개 해제
                </ActionButton>
              ) : (
                <ActionButton
                  variant="light"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      {
                        method: "post",
                        path: "hide",
                        json: { updatedAt: version },
                      },
                      "비공개로 전환했어요.",
                    )
                  }
                >
                  비공개로 전환
                </ActionButton>
              )}
            </div>

            <div>
              {redact ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {REDACT_NOTICE}
                  </p>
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
                    <ActionButton
                      variant="light"
                      onClick={() => setRedact(null)}
                    >
                      취소
                    </ActionButton>
                  </div>
                </div>
              ) : (
                <ActionButton
                  variant="light"
                  onClick={() =>
                    setRedact({ title: post.title, body: post.body })
                  }
                >
                  개인정보 가리기
                </ActionButton>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
