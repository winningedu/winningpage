// 회원 상세 "상담" 탭. 관리자가 남기는 수기 상담 기록의 등록과 목록(수정, 삭제 없음). 목업: 고객조회상담 관리자 화면 HTML.
// 폼 입력(draft)은 회원 상세(MemberDetail)가 들고 있어 탭을 오가도 남는다. 상담자 후보는 폼을 열 때만 읽는다.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import {
  localDateTimeIn,
  localDateTimeToUtc,
} from "@winning/core/time/localDateTime.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import {
  CONSULT_TEAM_NAME,
  type ConsultItem,
  type ConsultKind,
  type ConsultStatus,
  counselorLabel,
} from "@winning/shared/members/consult.js";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { site } from "@/config/site";
import { ApiError } from "@/lib/http/client";
import {
  createMemberConsult,
  fetchConsultCounselors,
  memberKeys,
} from "@/pages/admin/members/api";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { Field, Select, Textarea } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

/** 열린 등록 폼의 입력. 닫힌 폼은 null 이다. */
export interface ConsultDraft {
  kind: ConsultKind;
  /** 멘토 id, 운영팀은 TEAM. */
  counselor: string;
  status: ConsultStatus;
  /** datetime-local 값(보는 사람 시간대). */
  consultedAt: string;
  content: string;
}

interface ConsultPaneProps {
  memberId: string;
  /** 익명화된 회원(is_active false)이면 등록을 막는다. */
  inactive: boolean;
  items: ConsultItem[];
  draft: ConsultDraft | null;
  setDraft: (draft: ConsultDraft | null) => void;
}

const KIND_LABEL: Record<ConsultKind, string> = {
  callmentor: "콜멘토 상담",
  visit: "방문상담",
  online: "온라인상담",
  parent: "학부모 상담",
};

const STATUS_LABEL: Record<ConsultStatus, string> = {
  done: "완료",
  scheduled: "예정",
};

const TEAM = "team";

// 스쿨멘토는 콜멘토가 없어 폼에서만 뺀다(서버와 목록 배지는 4개 그대로).
const kindOptions = () =>
  (Object.keys(KIND_LABEL) as ConsultKind[]).filter(
    (kind) => kind !== "callmentor" || site.features.callmentor,
  );

export default function ConsultPane({
  memberId,
  inactive,
  items,
  draft,
  setDraft,
}: ConsultPaneProps) {
  const canEdit = useCanEditSection();
  const queryClient = useQueryClient();
  const counselors = useQuery({
    queryKey: memberKeys.consultCounselors(memberId),
    queryFn: ({ signal }) => fetchConsultCounselors(memberId, signal),
    enabled: draft !== null,
  });
  const create = useMutation({
    mutationFn: (sent: ConsultDraft) =>
      createMemberConsult(memberId, {
        kind: sent.kind,
        counselorId: sent.counselor === TEAM ? null : sent.counselor,
        status: sent.status,
        consultedAt: localDateTimeToUtc(sent.consultedAt, browserTimeZone()),
        content: sent.content.trim(),
      }),
    onSuccess: async () => {
      setDraft(null);
      toastSuccess("상담을 등록했습니다.");
      await queryClient.invalidateQueries({
        queryKey: memberKeys.consults(memberId),
      });
    },
    onError: (error) =>
      error instanceof ApiError
        ? toastError(error.detail)
        : reportAdminError("상담 등록 실패", error),
  });

  // 등록을 한 번 누른 뒤부터 빠진 칸을 알린다.
  const [tried, setTried] = useState(false);
  const missing = !draft
    ? ""
    : !draft.content.trim()
      ? "상담 내용을 입력해주세요."
      : !draft.consultedAt
        ? "상담 일시를 입력해주세요."
        : "";

  function open() {
    setTried(false);
    setDraft({
      kind: kindOptions()[0] as ConsultKind,
      counselor: TEAM,
      status: "done",
      consultedAt: localDateTimeIn(new Date(), browserTimeZone()),
      content: "",
    });
  }

  function submit(sent: ConsultDraft) {
    if (create.isPending) return;
    setTried(true);
    if (missing) return;
    create.mutate(sent);
  }

  const counselorBlocked = counselors.isPending || counselors.isError;

  return (
    <div className="bg-white p-6 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">상담 이력</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            전화, 방문, 온라인 상담 내용을 기록하고 조회합니다.
          </p>
        </div>
        {canEdit && !inactive && !draft && (
          <Button size="lg" className="min-h-11 font-semibold" onClick={open}>
            + 상담 등록
          </Button>
        )}
      </div>

      {canEdit && inactive && (
        <p className="mt-4 text-sm font-medium text-muted-foreground">
          탈퇴한 회원이라 상담을 등록할 수 없습니다.
        </p>
      )}

      {draft && (
        <div className="mt-4 border bg-muted/40 p-4">
          <div
            data-consult-fields
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <Field label="상담 유형">
              <Select
                value={draft.kind}
                onChange={(value) =>
                  setDraft({ ...draft, kind: value as ConsultKind })
                }
                aria-label="상담 유형"
              >
                {kindOptions().map((kind) => (
                  <option key={kind} value={kind}>
                    {KIND_LABEL[kind]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="상담자">
              <Select
                value={draft.counselor}
                onChange={(value) => setDraft({ ...draft, counselor: value })}
                aria-label="상담자"
              >
                <option value={TEAM}>{CONSULT_TEAM_NAME}</option>
                {(counselors.data?.items ?? []).map((mentor) => (
                  <option key={mentor.id} value={mentor.id}>
                    {counselorLabel(mentor.name)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="상태">
              <Select
                value={draft.status}
                onChange={(value) =>
                  setDraft({ ...draft, status: value as ConsultStatus })
                }
                aria-label="상태"
              >
                {(Object.keys(STATUS_LABEL) as ConsultStatus[]).map(
                  (status) => (
                    <option key={status} value={status}>
                      {STATUS_LABEL[status]}
                    </option>
                  ),
                )}
              </Select>
            </Field>
          </div>
          {counselors.isError && (
            <p
              role="alert"
              className="mt-2 text-sm font-medium text-destructive"
            >
              상담자 목록을 불러오지 못했습니다.
            </p>
          )}
          <div className="mt-3">
            <Field label="상담 일시">
              <Input
                type="datetime-local"
                required
                value={draft.consultedAt}
                onChange={(event) =>
                  setDraft({ ...draft, consultedAt: event.target.value })
                }
                className="h-10 w-full font-medium sm:w-auto"
              />
            </Field>
          </div>
          <div className="mt-3">
            <Textarea
              value={draft.content}
              onChange={(value) => setDraft({ ...draft, content: value })}
              placeholder="상담 내용을 입력하세요."
              rows={4}
              aria-label="상담 내용"
            />
          </div>
          {tried && missing && (
            <p
              role="alert"
              className="mt-2 text-sm font-medium text-destructive"
            >
              {missing}
            </p>
          )}
          <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              size="lg"
              className="min-h-11"
              onClick={() => setDraft(null)}
            >
              취소
            </Button>
            <Button
              size="lg"
              className="min-h-11 font-semibold"
              onClick={() => submit(draft)}
              disabled={create.isPending || counselorBlocked}
            >
              {create.isPending ? "등록 중..." : "등록"}
            </Button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <p className="mt-6 py-12 text-center text-sm text-muted-foreground">
          등록된 상담이 없습니다.
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{KIND_LABEL[item.kind]}</Badge>
                <Badge
                  variant={
                    item.status === "scheduled" ? "default" : "secondary"
                  }
                  data-status={item.status}
                >
                  {STATUS_LABEL[item.status]}
                </Badge>
                <span className="text-sm text-muted-foreground">
                  {formatDateTimeDotted(item.consultedAt)}
                </span>
              </div>
              <p className="mt-2 text-sm whitespace-pre-wrap break-words text-foreground">
                {item.content}
              </p>
              <p className="mt-2 text-xs font-medium text-muted-foreground">
                상담자: {item.counselorName}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
