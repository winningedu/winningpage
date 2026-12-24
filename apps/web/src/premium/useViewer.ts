// 프리미엄 화면을 보는 사람. 학부모면 자녀를 골라야 한다.

import { useAuth } from "@/context/AuthProvider";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";

export function useViewer() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { data: profile, isError } = useMyProfile(!!userId);
  const isParent =
    !!profile &&
    classifyMember({
      role: profile.role,
      memberType: profile.member_type,
    }) === "parent";
  return { userId, profile, isError, isParent };
}
