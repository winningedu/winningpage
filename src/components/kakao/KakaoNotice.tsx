// 카카오 결과 화면이 취소, 실패, 이메일 미인증으로 돌려보낸 화면(라우터 state.kakaoNotice)의 안내.
// 취소와 실패는 문구로, 이메일 미인증은 안내 창으로 알린다. 카카오 버튼 화면과 회원 유형 선택이 같이 쓴다.
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import KakaoEmailDialog from "@/components/kakao/KakaoEmailDialog";
import { KAKAO_COPY } from "@/lib/kakao/copy";

interface KakaoNoticeProps {
  /** 안내 창의 [이메일로 가입하기]. 없으면 창만 닫는다. */
  onEmailSignup?: () => void;
  /** 다른 문구(이동 중, 시작 실패)가 있을 때 돌아온 문구를 가린다. */
  hideText?: boolean;
}

const RETURNED_TEXT: Record<string, string> = {
  cancelled: KAKAO_COPY.cancelled,
  error: KAKAO_COPY.failed,
};

function returnedNotice(state: unknown): string | null {
  if (
    state &&
    typeof state === "object" &&
    "kakaoNotice" in state &&
    typeof state.kakaoNotice === "string"
  ) {
    return state.kakaoNotice;
  }
  return null;
}

export default function KakaoNotice({
  onEmailSignup,
  hideText = false,
}: KakaoNoticeProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [notice] = useState(() => returnedNotice(location.state));
  const [dialogOpen, setDialogOpen] = useState(notice === "email_unverified");
  const text = notice && RETURNED_TEXT[notice];

  // 새로고침에 다시 뜨지 않도록 기록의 state 에서 지운다. 이번 방문의 문구와 창은 위 state 가 들고 있다.
  useEffect(() => {
    if (returnedNotice(location.state) === null) return;
    const { kakaoNotice: _read, ...rest } = location.state as Record<
      string,
      unknown
    >;
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      { replace: true, state: rest },
    );
  }, [location, navigate]);

  return (
    <>
      {text && !hideText && (
        <p role="alert" className="break-keep text-center text-xs text-error">
          {text}
        </p>
      )}
      <KakaoEmailDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onEmailSignup={() => {
          setDialogOpen(false);
          onEmailSignup?.();
        }}
      />
    </>
  );
}
