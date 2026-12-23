import { formatDateTimeDotted } from "@winning/core/time/format.js";
import type { AdminQnaDetail } from "@winning/shared/qna/admin.js";
import {
  KIND_LABEL,
  ORG_TYPE_LABEL,
  STATUS_LABEL,
} from "@winning/shared/qna/labels.js";
import { QNA_INTRO_STATUSES } from "@winning/shared/qna/posts.js";
import type { ReactNode } from "react";
import { useQnaAssignees } from "@/pages/admin/qna/api";
import Section from "@/pages/admin/qna/Section";
import UnpublishButton from "@/pages/admin/qna/UnpublishButton";
import { useRunAction } from "@/pages/admin/qna/useRunAction";
import { Field, Select } from "@/pages/admin/shared/formFields";

interface PostInfoProps {
  post: AdminQnaDetail;
  canEdit: boolean;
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
    post.hiddenAt && "미게시",
    post.redactedAt && "가림",
    post.deletedAt && "삭제",
  ].filter((flag): flag is string => Boolean(flag));
}

// 글 정보 칸. 상태 선택과 담당자 지정은 도입 문의만 한다(Q7, 결정 27). 이용 문의와 기타 상태는 답변을 따른다.
export default function PostInfo({ post, canEdit }: PostInfoProps) {
  const isIntro = post.kind === "intro";
  const assignees = useQnaAssignees(isIntro);
  const { run } = useRunAction(post.id);
  const version = post.updatedAt;
  const flags = flagsOf(post);

  function changeStatus(value: string) {
    const status = QNA_INTRO_STATUSES.find((item) => item === value);
    if (!status) return;
    void run(
      { method: "patch", path: "status", json: { updatedAt: version, status } },
      "상태를 바꿨어요.",
    );
  }

  function changeAssignee(value: string) {
    void run(
      {
        method: "patch",
        path: "assignee",
        json: { updatedAt: version, assigneeId: value || null },
      },
      "담당자를 바꿨어요.",
    );
  }

  const assigneeName =
    assignees.data?.items.find((item) => item.id === post.assigneeId)?.name ??
    (post.assigneeId ? "알 수 없는 관리자" : "-");

  return (
    <Section title="문의 정보">
      <Row label="유형">{KIND_LABEL[post.kind]}</Row>
      <Row label="상태">
        <div className="flex flex-wrap items-center gap-3">
          {isIntro && canEdit ? (
            <div className="w-40">
              <Field label="상태">
                <Select value={post.status} onChange={changeStatus}>
                  {QNA_INTRO_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABEL[status]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : (
            <span>{STATUS_LABEL[post.status]}</span>
          )}
          {canEdit && <UnpublishButton post={post} />}
        </div>
      </Row>
      <Row label="작성자">
        {`${post.authorName}${post.authorOrg ? ` (${post.authorOrg})` : ""}`}
      </Row>
      <Row label="등록일">{formatDateTimeDotted(post.createdAt)}</Row>
      <Row label="표시">
        <span className="flex flex-wrap gap-2">
          {flags.map((flag) => (
            <span key={flag} className="rounded-sm bg-muted px-2 py-0.5">
              {flag}
            </span>
          ))}
          {flags.length === 0 && "-"}
        </span>
      </Row>
      {post.intro && (
        <>
          <Row label="기관명">{post.intro.orgName}</Row>
          <Row label="기관 유형">{ORG_TYPE_LABEL[post.intro.orgType]}</Row>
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
                    onChange={changeAssignee}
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
    </Section>
  );
}
