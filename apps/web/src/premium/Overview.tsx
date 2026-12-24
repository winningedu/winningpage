// 학생과 계약 학부모의 학생종합현황표. 무엇을 담을지는 서버가 정하고 표는 콘솔과 같은 부품을 쓴다.

import OverviewSheetView from "@/components/premium-overview/OverviewSheetView";
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";
import { usePremiumOverview } from "@/premium/api";
import ByChild from "@/premium/ByChild";

/** parentOfId 는 학부모가 고른 자녀. 학생 본인은 비운다. */
function Sheet({ parentOfId }: { parentOfId?: string }) {
  const { data, error } = usePremiumOverview(parentOfId);
  // 볼 수 없게 된 것은 받은 자료가 있어도 바로 감춘다.
  if (
    error instanceof ApiError &&
    (error.status === 403 || error.status === 404)
  ) {
    return (
      <h2 className="py-10 text-center text-lg font-bold">{error.detail}</h2>
    );
  }
  // 그 밖의 재조회 실패는 받은 것을 그대로 둔다.
  if (!data) {
    return error ? (
      <p role="alert">종합현황표를 불러오지 못했어요.</p>
    ) : (
      <p>불러오는 중이에요</p>
    );
  }
  const materials = "/premium/materials";
  return (
    <div className="space-y-4 rounded-[1.25rem] bg-white p-5 shadow-sm">
      <OverviewSheetView
        sheet={data}
        materialsHref={
          parentOfId ? `${materials}?studentId=${parentOfId}` : materials
        }
      />
      {!data.progress && (
        <p>학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요</p>
      )}
    </div>
  );
}

export default function Overview() {
  const { session } = useAuth();
  const { data: profile, isError } = useMyProfile(!!session?.user.id);
  const isParent =
    !!profile &&
    classifyMember({
      role: profile.role,
      memberType: profile.member_type,
    }) === "parent";

  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-180 space-y-4 px-5 py-10">
        <h1 className="text-xl font-bold text-[#0f1e4a]">학생종합현황표</h1>
        {!profile ? (
          isError ? (
            <p role="alert">정보를 불러오지 못했어요.</p>
          ) : (
            <p>불러오는 중이에요</p>
          )
        ) : isParent ? (
          <ByChild>
            {(childId) => <Sheet key={childId} parentOfId={childId} />}
          </ByChild>
        ) : (
          <Sheet />
        )}
      </div>
    </main>
  );
}
