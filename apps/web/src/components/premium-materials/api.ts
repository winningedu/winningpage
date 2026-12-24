// 콘솔과 본사가 함께 쓰는 자료함의 서버 호출. 어느 라우트를 부를지는 부르는 쪽이 base 와 주소로 정한다.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PREMIUM_MIME_BY_EXT,
  premiumDownloadSchema,
  type premiumMaterialCreateSchema,
  premiumMaterialListSchema,
  premiumMaterialSchema,
  premiumUploadUrlSchema,
} from "@winning/shared/premium/materials.js";
import { premiumMaterialSummarySchema } from "@winning/shared/premium/rounds.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { putSignedUpload } from "@/lib/storage/signedUpload";

// 올리기와 지우기가 요약과 목록을 함께 다시 읽도록 학생 하나를 앞머리로 둔다.
export const materialKeys = {
  student: (studentId: string) => ["premium-materials", studentId] as const,
};

/** url 은 학년도까지 붙인 요약 라우트다. */
export function useMaterialSummary(studentId: string, url: string) {
  return useQuery({
    queryKey: [...materialKeys.student(studentId), "summary", url],
    queryFn: ({ signal }) =>
      api.get(url, { signal }).json(premiumMaterialSummarySchema),
  });
}

export function useMaterials(base: string, studentId: string) {
  return useQuery({
    queryKey: [...materialKeys.student(studentId), "list", base],
    queryFn: ({ signal }) =>
      api
        .get(`${base}?studentId=${studentId}`, { signal })
        .json(premiumMaterialListSchema),
  });
}

// 완료 요청은 서버가 파일을 내려받아 확인하므로 기본 15초보다 오래 기다린다.
const COMPLETE_TIMEOUT_MS = 60_000;

// 주소를 받아 임시 버킷에 직접 올린 뒤 완료를 요청한다. 완료만 따로 두어, 결과를 모르는 실패는 같은 본문으로 다시 보낸다.
export function useUploadMaterial(base: string, studentId: string) {
  const client = useQueryClient();
  const complete = useMutation({
    mutationFn: (json: z.input<typeof premiumMaterialCreateSchema>) =>
      api
        .post(base, { json, timeout: COMPLETE_TIMEOUT_MS })
        .json(premiumMaterialSchema),
    onSettled: () =>
      client.invalidateQueries({ queryKey: materialKeys.student(studentId) }),
  });
  const upload = useMutation({
    mutationFn: async ({
      file,
      target,
    }: {
      file: File;
      target: Pick<
        z.input<typeof premiumMaterialCreateSchema>,
        "kind" | "item" | "roundId"
      >;
    }) => {
      const { tempName, uploadUrl } = await api
        .post(`${base}/upload-url`, { json: { fileName: file.name } })
        .json(premiumUploadUrlSchema);
      // 주소를 받았으면 서버가 확장자를 받아들인 것이다.
      const ext = file.name.split(".").pop()?.toLowerCase();
      await putSignedUpload(uploadUrl, file, {
        contentType:
          PREMIUM_MIME_BY_EXT[ext as keyof typeof PREMIUM_MIME_BY_EXT],
      });
      return { studentId, ...target, fileName: file.name, tempName };
    },
    onSuccess: (body) => complete.mutate(body),
  });

  // 응답이 없거나 5xx 면 서버에 저장됐는지 알 수 없다. 파일을 다시 올리면 자료가 둘 생긴다.
  const unknown =
    complete.error instanceof ApiError &&
    (complete.error.status === null || complete.error.status >= 500);
  const body = complete.variables;
  return {
    start: (input: Parameters<typeof upload.mutate>[0]) => {
      complete.reset();
      upload.mutate(input);
    },
    resume: unknown && body ? () => complete.mutate(body) : null,
    isPending: upload.isPending || complete.isPending,
    error: upload.error ?? complete.error,
  };
}

// 주소는 600초만 살아 누를 때마다 받는다. 첨부 응답이라 화면은 그대로 있다.
export function useDownloadMaterial(base: string) {
  return useMutation({
    mutationFn: (id: string) =>
      api.get(`${base}/${id}/download`).json(premiumDownloadSchema),
    onSuccess: ({ url }) => {
      const link = document.createElement("a");
      link.href = url;
      link.click();
    },
  });
}

// 지우기는 서버에서 숨김이다. 요약의 자료 수도 함께 다시 읽는다.
export function useDeleteMaterial(base: string, studentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`${base}/${id}`);
    },
    // 다른 사람이 먼저 지운 것(404)일 수 있어 실패해도 다시 읽는다.
    onSettled: () =>
      client.invalidateQueries({ queryKey: materialKeys.student(studentId) }),
  });
}
