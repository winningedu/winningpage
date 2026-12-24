// 콘솔과 본사가 함께 쓰는 자료함의 서버 호출. 어느 라우트를 부를지는 부르는 쪽이 base 와 주소로 정한다.

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  premiumDownloadSchema,
  premiumMaterialListSchema,
} from "@winning/shared/premium/materials.js";
import { premiumMaterialSummarySchema } from "@winning/shared/premium/rounds.js";
import { api } from "@/lib/http/client";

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
