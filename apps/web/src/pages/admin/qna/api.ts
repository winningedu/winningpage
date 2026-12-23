// 온라인문의 관리 화면의 서버 호출. 응답은 packages/shared/qna 계약 스키마로 검증하고 조회는 react-query 키로 묶는다.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AdminExportQuery,
  type AdminListQuery,
  type adminAlertRecipientsBody,
  adminAlertRecipientsSchema,
  adminAnswerSavedSchema,
  type adminAssigneeBody,
  adminAssigneesSchema,
  adminDetailSchema,
  adminExportSchema,
  adminListSchema,
  type adminMemoBody,
  type adminRedactBody,
  adminSavedSchema,
  type adminStatusBody,
  type adminVersionBody,
} from "@winning/shared/qna/admin.js";
import { attachmentUrlSchema } from "@winning/shared/qna/uploads.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";

/** 답변 외 동작. 하위 경로마다 감사 행이 따로 남는다. */
export type QnaAction =
  | { method: "patch"; path: "status"; json: z.input<typeof adminStatusBody> }
  | { method: "patch"; path: "memo"; json: z.input<typeof adminMemoBody> }
  | {
      method: "patch";
      path: "assignee";
      json: z.input<typeof adminAssigneeBody>;
    }
  | {
      method: "post";
      path: "hide" | "unhide";
      json: z.input<typeof adminVersionBody>;
    }
  | { method: "post"; path: "redact"; json: z.input<typeof adminRedactBody> };

const BASE = "admin/qna";

const keys = {
  all: ["admin", "qna"] as const,
  list: (query: AdminListQuery) => [...keys.all, "list", query] as const,
  detail: (id: string) => [...keys.all, "detail", id] as const,
  assignees: () => [...keys.all, "assignees"] as const,
  alertRecipients: () => [...keys.all, "alert-recipients"] as const,
};

const postPath = (id: string) => `${BASE}/posts/${encodeURIComponent(id)}`;

/** 필터 값이 있는 것만 kind, status, page 순서로 붙인다. */
function searchOf(query: Partial<AdminListQuery>): string {
  const params = new URLSearchParams();
  if (query.kind) params.set("kind", query.kind);
  if (query.status) params.set("status", query.status);
  if (query.page) params.set("page", String(query.page));
  return params.toString();
}

export function useQnaList(query: AdminListQuery) {
  return useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/posts?${searchOf(query)}`, { signal })
        .json(adminListSchema),
  });
}

/** 엑셀용 전체 목록. 게이트를 지난 뒤에만 부른다. */
export function fetchQnaExport(query: AdminExportQuery) {
  const search = searchOf(query);
  return api
    .get(search ? `${BASE}/export?${search}` : `${BASE}/export`)
    .json(adminExportSchema);
}

/** 글 한 건. 새로고침과 다른 관리자의 변경을 늘 서버 값으로 보도록 캐시하지 않는다. */
export function useQnaDetail(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    gcTime: 0,
    queryFn: ({ signal }) =>
      api.get(postPath(id), { signal }).json(adminDetailSchema),
  });
}

/** 도입 문의 담당자 후보(본사 관리자). */
export function useQnaAssignees(enabled: boolean) {
  return useQuery({
    queryKey: keys.assignees(),
    enabled,
    queryFn: ({ signal }) =>
      api.get(`${BASE}/assignees`, { signal }).json(adminAssigneesSchema),
  });
}

/** 새 문의 알림 받는 직원(지금도 본사 관리자인 직원만)과 저장 토큰 updatedAt. */
export function useQnaAlertRecipients() {
  return useQuery({
    queryKey: keys.alertRecipients(),
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/alert-recipients`, { signal })
        .json(adminAlertRecipientsSchema),
  });
}

/** 받는 직원 전체를 통째로 바꾼다. 끝나면(성공이든 충돌이든) 다시 받아 다음 저장이 새 updatedAt 을 쓰게 한다. */
export function useQnaAlertRecipientsSave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (json: z.input<typeof adminAlertRecipientsBody>) =>
      api
        .put(`${BASE}/alert-recipients`, { json })
        .json(adminAlertRecipientsSchema),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: keys.alertRecipients() }),
  });
}

/** 끝나면(성공이든 충돌이든) 목록과 상세를 다시 받아 다음 동작이 새 updatedAt 을 쓰게 한다. */
function useRefreshAll() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: keys.all });
}

export function useQnaAnswer(id: string) {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (json: { updatedAt: string; body: string }) =>
      api.post(`${postPath(id)}/answer`, { json }).json(adminAnswerSavedSchema),
    onSettled: refresh,
  });
}

export function useQnaAction(id: string) {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (action: QnaAction) =>
      api[action.method](`${postPath(id)}/${action.path}`, {
        json: action.json,
      }).json(adminSavedSchema),
    onSettled: refresh,
  });
}

/** 누를 때마다 서명 URL 하나(서버가 파일별 감사 행을 남긴다). */
export function useQnaAttachmentUrl(id: string) {
  return useMutation({
    mutationFn: (attId: string) =>
      api
        .get(`${postPath(id)}/attachments/${encodeURIComponent(attId)}`)
        .json(attachmentUrlSchema),
  });
}
