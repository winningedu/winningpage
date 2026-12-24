import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  designationClassListSchema,
  designationCreatedSchema,
  type designationCreateSchema,
  designationListSchema,
  designationParentListSchema,
  designationStudentListSchema,
} from "@winning/shared/premium/designation.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";

const BASE = "admin/premium-designations";

export const designationKeys = {
  all: ["admin", "premium-designations"] as const,
  list: (page: number) => [...designationKeys.all, "list", page] as const,
  students: (q: string) => [...designationKeys.all, "students", q] as const,
  parents: (studentId: string) =>
    [...designationKeys.all, "parents", studentId] as const,
  classes: () => [...designationKeys.all, "classes"] as const,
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
