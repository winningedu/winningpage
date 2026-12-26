// 프리미엄 화면을 보는 사람에 따라 본문을 가른다. 학부모면 자녀를 골라야 한다.

import type { ReactNode } from "react";
import { useAuth } from "@/context/AuthProvider";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";
import ByChild from "@/premium/ByChild";
import LoginRedirect from "@/premium/LoginRedirect";

interface ViewerGateProps {
  /** 학생 본인의 화면. */
  own: (userId: string) => ReactNode;
  /** 학부모가 고른 자녀의 화면. */
  child: (childId: string) => ReactNode;
}

export default function ViewerGate({ own, child }: ViewerGateProps) {
  const { session, isReady } = useAuth();
  const userId = session?.user.id;
  const { data: profile, isError } = useMyProfile(!!userId);
  if (isReady && !userId) return <LoginRedirect />;
  if (!userId || !profile) {
    if (isError) return <p role="alert">정보를 불러오지 못했어요.</p>;
    return <p>불러오는 중이에요</p>;
  }
  const isParent =
    classifyMember({
      role: profile.role,
      memberType: profile.member_type,
    }) === "parent";
  // 서버는 학부모에게 자녀 id 를 요구한다.
  if (isParent) return <ByChild>{child}</ByChild>;
  return own(userId);
}
