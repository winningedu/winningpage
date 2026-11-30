import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/http/client";
import { parentChildResponse } from "../../../../shared/growth/parent-child.js";

export type ParentChildGate =
  | { status: "loading" }
  | { status: "not-linked" }
  | { status: "linked"; childName: string | null };

// 알림톡 링크로 바로 들어와도 동작하도록 회원유형과 연결 판정을 페이지 안에서 한다.
// 서버(GET /api/growth/parent-child)는 호출자가 학부모이고 이 자녀와 승인(approved)된 연결일 때만 이름을 준다.
// 학부모가 아니거나 연결이 없거나 조회가 실패하면 모두 not-linked 다. 진짜 방어선은 리포트 조회의 서버 재검증(403)이다.
export function useParentChild(childId: string | undefined): ParentChildGate {
  const query = useQuery({
    queryKey: ["growth", "parent-child", childId ?? null],
    queryFn: ({ signal }) =>
      api
        .get("growth/parent-child", {
          searchParams: { childId: childId ?? "" },
          signal,
        })
        .json(parentChildResponse),
    enabled: childId !== undefined,
    retry: false,
  });

  if (childId === undefined || query.isError) return { status: "not-linked" };
  if (query.isPending) return { status: "loading" };
  return { status: "linked", childName: query.data.childName };
}
