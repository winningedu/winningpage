import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { designationListSchema } from "@winning/shared/premium/designation.js";
import { api } from "@/lib/http/client";

const BASE = "admin/premium-designations";

export const designationKeys = {
  all: ["admin", "premium-designations"] as const,
  list: (page: number) => [...designationKeys.all, "list", page] as const,
};

export function useDesignationList(page: number) {
  return useQuery({
    queryKey: designationKeys.list(page),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      api.get(`${BASE}?page=${page}`, { signal }).json(designationListSchema),
  });
}
