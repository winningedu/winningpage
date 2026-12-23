// 온라인문의 게시판 브라우저 호출(/api/qna/*)의 react-query 훅. 응답은 packages/shared/qna 의 zod 스키마로 읽는다.
// 쓰기는 useMutation 이고, 호출한 화면이 isPending 으로 버튼을 막는다(두 번 누름 방지, Idempotency-Key 없음).

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  authorPreviewSchema,
  type CreatePostInput,
  postDetailSchema,
  postListSchema,
  postSavedSchema,
  type QnaListQuery,
  type UpdatePostInput,
} from "@winning/shared/qna/posts.js";
import {
  attachmentUrlSchema,
  QNA_SIGNED_URL_SECONDS,
  type QnaMime,
  uploadUrlResponse,
} from "@winning/shared/qna/uploads.js";
import { ApiError, api } from "@/lib/http/client";
import { putSignedUpload } from "@/lib/storage/signedUpload";
import { supabase } from "@/lib/supabase";

const KEYS = {
  all: ["qna"],
  list: (query: QnaListQuery) => ["qna", "posts", query],
  post: (id: string) => ["qna", "post", id],
} as const;

function listSearchParams(query: QnaListQuery): Record<string, string> {
  return {
    page: String(query.page),
    mine: String(query.mine),
    ...(query.kind ? { kind: query.kind } : {}),
    ...(query.q ? { q: query.q } : {}),
  };
}

/** 목록. "내 문의" 가 401 이면 세션을 갱신하고 한 번 더 부른다(서버는 회원을 못 풀면 401, 검토 14 N3). */
export function useQnaPosts(query: QnaListQuery) {
  return useQuery({
    queryKey: KEYS.list(query),
    queryFn: async ({ signal }) => {
      const load = () =>
        api
          .get("qna/posts", { searchParams: listSearchParams(query), signal })
          .json(postListSchema);
      try {
        return await load();
      } catch (error) {
        if (!(query.mine && error instanceof ApiError && error.status === 401))
          throw error;
        await supabase.auth.refreshSession();
        return load();
      }
    },
    placeholderData: keepPreviousData,
  });
}

export function useQnaPost(id: string) {
  return useQuery({
    queryKey: KEYS.post(id),
    queryFn: ({ signal }) =>
      api.get(`qna/posts/${id}`, { signal }).json(postDetailSchema),
    retry: false,
  });
}

/** 글쓰기 화면의 작성자 미리보기. 저장할 때 서버가 채우는 이름과 소속을 그대로 받는다. */
export function useQnaAuthor(enabled: boolean) {
  return useQuery({
    queryKey: ["qna", "author"],
    queryFn: ({ signal }) =>
      api.get("qna/posts/author", { signal }).json(authorPreviewSchema),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (json: CreatePostInput) =>
      api.post("qna/posts", { json }).json(postSavedSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useUpdatePost(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (json: UpdatePostInput) =>
      api.patch(`qna/posts/${id}`, { json }).json(postSavedSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.all }),
  });
}

export function useDeletePost(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.delete(`qna/posts/${id}`);
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: KEYS.post(id) });
      return queryClient.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

/**
 * 업로드 URL 을 받아 파일을 올린다. 형식은 신고한 mime 과 같게 보낸다(검토 11 W2).
 * cacheControl 은 60초: 숨김, 비밀 전환, 빼기, 삭제 뒤 CDN 캐시가 오래 열리지 않게 한다.
 */
export function useUploadAttachment() {
  return useMutation({
    // mime 은 확장자로 채운 형식이다. 브라우저가 file.type 을 비워 보내는 경우가 있다.
    mutationFn: async ({ file, mime }: { file: File; mime: QnaMime }) => {
      const target = await api
        .post("qna/upload-url", {
          json: { fileName: file.name, mimeType: mime, byteSize: file.size },
        })
        .json(uploadUrlResponse);
      await putSignedUpload(target.signedUrl, file, {
        cacheControl: String(QNA_SIGNED_URL_SECONDS),
        contentType: mime,
      });
      return target.attachmentId;
    },
  });
}

/** 아직 글에 붙지 않은 첨부를 버린다. */
export function useDiscardUpload() {
  return useMutation({
    mutationFn: async (attachmentId: string) => {
      await api.delete(`qna/uploads/${attachmentId}`);
    },
  });
}

/** 누를 때마다 짧은 서명 URL 을 새로 받는다(결정 20 내려받기마다 권한 확인). */
export function useAttachmentUrl() {
  return useMutation({
    mutationFn: (attachmentId: string) =>
      api.get(`qna/attachments/${attachmentId}`).json(attachmentUrlSchema),
  });
}
