// 계약 학부모의 자녀 고르기. 고른 자녀는 주소의 studentId 에 남는다.
// 주소의 자녀가 내 자녀가 아니면 그대로 넘겨 서버가 거절하게 한다. 다른 자녀로 바꾸지 않는다.

import { type ReactNode, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError } from "@/lib/http/client";
import { useMyProfile } from "@/lib/mypage/hooks";
import { cn } from "@/lib/utils";
import { usePremiumChildren } from "@/premium/api";

interface ByChildProps {
  children: (studentId: string) => ReactNode;
}

export default function ByChild({ children }: ByChildProps) {
  const [params, setParams] = useSearchParams();
  const { data: profile } = useMyProfile();
  const { data, error } = usePremiumChildren();
  // 빈 값은 없는 것으로 본다.
  const requested = params.get("studentId") || undefined;
  const firstId = data?.children[0]?.id;
  // 처음 고른 자녀도 주소에 남긴다. 뒤로 가기에는 쌓지 않는다.
  useEffect(() => {
    if (!requested && firstId) {
      setParams({ studentId: firstId }, { replace: true });
    }
  }, [requested, firstId, setParams]);
  // 거절은 장애와 다르게 서버의 문구를 그대로 보인다.
  if (error instanceof ApiError && error.status === 403) {
    return (
      <h2 className="py-10 text-center text-lg font-bold">{error.detail}</h2>
    );
  }
  if (!data) {
    return error ? (
      <p role="alert">자녀 목록을 불러오지 못했어요.</p>
    ) : (
      <p>불러오는 중이에요</p>
    );
  }
  const list = data.children;
  const childId = requested ?? firstId;
  if (!childId) return <p>연결된 자녀가 없어요</p>;
  const child = list.find(({ id }) => id === childId);
  return (
    <>
      {child && (
        // 학부모 이름이 비면 고른 자녀의 이름으로 만든다. 저장하지 않는다.
        <p className="font-semibold text-[#0f1e4a]">
          {profile?.name || `${child.name} 학부모`}
        </p>
      )}
      {list.length > 1 && (
        <nav aria-label="자녀 선택" className="flex flex-wrap gap-2">
          {list.map(({ id, name }) => (
            <Link
              key={id}
              to={`?studentId=${id}`}
              aria-current={id === childId ? "true" : undefined}
              className={cn(
                "rounded-full border px-4 py-1.5 text-sm",
                id === childId ? "bg-[#0f1e4a] text-white" : "bg-white",
              )}
            >
              {name}
            </Link>
          ))}
        </nav>
      )}
      {children(childId)}
    </>
  );
}
