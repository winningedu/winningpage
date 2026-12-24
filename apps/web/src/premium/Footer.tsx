import { Link } from "react-router";
import { site } from "@/config/site";
import { useAuth } from "@/context/AuthProvider";
import { trackEvent } from "@/lib/analytics";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";

export default function Footer() {
  const { session, isReady } = useAuth();
  const signedIn = isReady && !!session?.user;
  const { data: profile } = useMyProfile(signedIn);
  // 문의 단추는 학부모에게만 보인다(NOTI-006).
  const isParent =
    signedIn &&
    !!profile &&
    classifyMember({
      role: profile.role,
      memberType: profile.member_type,
    }) === "parent";

  return (
    <footer className="flex flex-col items-center gap-3 border-t border-black/5 bg-white px-5 py-8 text-center text-sm text-[#5b6478]">
      <p className="break-keep">
        프리미엄 컨설팅 회원에게 제공하는 회원 전용 서비스예요
      </p>
      {isParent && site.company.kakaoChannelUrl && (
        <a
          href={site.company.kakaoChannelUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() =>
            trackEvent("kakao_inquiry_click", { location: "footer" })
          }
          className="inline-flex h-11 items-center rounded-full bg-[#fee500] px-6 font-semibold text-[#191919]"
        >
          카카오톡 문의하기
        </a>
      )}
      <div className="flex gap-4">
        <Link to="/terms" className="hover:underline">
          이용약관
        </Link>
        <Link to="/privacy" className="font-semibold hover:underline">
          개인정보처리방침
        </Link>
      </div>
      <p>
        © {site.brandName} | {site.siteName}
      </p>
    </footer>
  );
}
