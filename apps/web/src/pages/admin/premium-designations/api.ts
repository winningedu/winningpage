import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  designationClassListSchema,
  designationContactSchema,
  designationCreatedSchema,
  type designationCreateSchema,
  designationDetailSchema,
  designationListSchema,
  designationParentListSchema,
  designationReleasedSchema,
  designationStudentListSchema,
  designationUpdatedSchema,
  type designationUpdateSchema,
} from "@winning/shared/premium/designation.js";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import {
  premiumMaterialSummarySchema,
  type premiumOptionSchema,
} from "@winning/shared/premium/rounds.js";
import type { z } from "zod";
import { materialKeys } from "@/components/premium-materials/api";
import { api } from "@/lib/http/client";
import { isVersionConflict } from "@/pages/admin/premium-designations/conflict";

const BASE = "admin/premium-designations";

const designationKeys = {
  all: ["admin", "premium-designations"] as const,
  list: (page: number) => [...designationKeys.all, "list", page] as const,
  students: (q: string) => [...designationKeys.all, "students", q] as const,
  parents: (studentId: string) =>
    [...designationKeys.all, "parents", studentId] as const,
  classes: () => [...designationKeys.all, "classes"] as const,
  detail: (id: string) => [...designationKeys.all, "detail", id] as const,
};

export function useDesignationList(page: number) {
  return useQuery({
    queryKey: designationKeys.list(page),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      api.get(`${BASE}?page=${page}`, { signal }).json(designationListSchema),
  });
}

export function useStudentSearch(q: string) {
  return useQuery({
    queryKey: designationKeys.students(q),
    enabled: q !== "",
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/students?q=${encodeURIComponent(q)}`, { signal })
        .json(designationStudentListSchema),
  });
}

export function useStudentParents(studentId: string | undefined) {
  return useQuery({
    queryKey: designationKeys.parents(studentId ?? ""),
    enabled: !!studentId,
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/students/${studentId}/parents`, { signal })
        .json(designationParentListSchema),
  });
}

export function useClasses() {
  return useQuery({
    queryKey: designationKeys.classes(),
    queryFn: ({ signal }) =>
      api.get(`${BASE}/classes`, { signal }).json(designationClassListSchema),
  });
}

export function useCreateDesignation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: z.input<typeof designationCreateSchema>) =>
      api.post(BASE, { json: body }).json(designationCreatedSchema),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: designationKeys.all }),
  });
}

export function useDesignation(id: string) {
  return useQuery({
    queryKey: designationKeys.detail(id),
    gcTime: 0,
    queryFn: ({ signal }) =>
      api.get(`${BASE}/${id}`, { signal }).json(designationDetailSchema),
  });
}

// 부를 때마다 열람 기록이 남으므로 캐시하지 않고 수정할 때만 부른다.
export function useRevealContact(id: string) {
  return useMutation({
    mutationFn: () =>
      api.get(`${BASE}/${id}/contact`).json(designationContactSchema),
  });
}

// 성공이든 version 충돌이든 최신 값을 다시 읽는다.
export function useUpdateDesignation(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: z.input<typeof designationUpdateSchema>) =>
      api.put(`${BASE}/${id}`, { json: body }).json(designationUpdatedSchema),
    onSettled: (_data, error) => {
      if (error && !isVersionConflict(error)) return;
      return client.invalidateQueries({ queryKey: designationKeys.all });
    },
  });
}

export function useReleaseDesignation(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (version: number) =>
      api
        .post(`${BASE}/${id}/release`, { json: { version } })
        .json(designationReleasedSchema),
    onSettled: () =>
      client.invalidateQueries({ queryKey: designationKeys.all }),
  });
}

const REGULAR_ROUNDS = PREMIUM_ITEMS.filter(
  (entry) => entry.kind === "정기",
).flatMap(({ item, rounds }) =>
  rounds.map((_, index) => ({ item, round: index + 1 })),
);

export function useCreateRounds(studentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (schoolYear: number) =>
      api
        .post(`${BASE}/students/${studentId}/rounds`, {
          json: { schoolYear, rounds: REGULAR_ROUNDS },
        })
        .json(premiumMaterialSummarySchema),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: materialKeys.student(studentId) }),
  });
}

export function useSetOption(studentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: z.input<typeof premiumOptionSchema>) =>
      api
        .put(`${BASE}/students/${studentId}/options`, { json: body })
        .json(premiumMaterialSummarySchema),
    onSettled: () =>
      client.invalidateQueries({ queryKey: materialKeys.student(studentId) }),
  });
}
