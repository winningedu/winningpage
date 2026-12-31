// 카카오 로그인 화면 문구. 출처: kakao-signup-notes/copy.md(2026-12-01 초안, 12/01 결정 반영).
// 버튼 글자는 카카오 로그인 디자인 가이드가 허용하는 "카카오 로그인"만 쓴다(copy.md 의 "카카오로 시작하기"를 대신한다).
// 번호는 copy.md 절 번호다.

import { site } from "@/config/site";

/** 카카오 로그인 버튼 글자(로그인 화면, 가입 방법 선택 공통). */
export const KAKAO_LOGIN_LABEL = "카카오 로그인";

export const KAKAO_COPY = {
  // 1. 가입 방법 선택
  methodTitle: { student: "학생 회원으로", parent: "학부모 회원으로" },
  methodTitleLine2: "가입 방법을 선택해 주세요",
  methodHelper: "이메일 인증과 비밀번호 입력 없이 가입할 수 있어요.",
  emailSignup: "이메일로 가입하기",
  // 1-1. 카카오로 돌아온 뒤 가입 폼
  emailLocked: "카카오 계정 이메일로 가입해요.",
  phoneLocked: "카카오 계정의 휴대폰 번호예요.",
  // 2. 로그인 화면
  divider: "간편 로그인",
  leaving: "카카오로 이동 중...",
  // 3. 같은 이메일 계정에 처음 한 번 연결
  linkTitle: "이미 가입한 계정이 있어요",
  linkTitleLine2: "처음 한 번만 비밀번호로 로그인해 주세요",
  linkBodyLine2:
    "비밀번호로 한 번 로그인하면 카카오가 연결되고, 다음부터는 카카오로 바로 로그인할 수 있어요.",
  linkPasswordLabel: "비밀번호",
  linkPasswordPlaceholder: "비밀번호를 입력해 주세요.",
  linkSubmit: "로그인하고 카카오 연결",
  linkSubmitting: "연결 중...",
  linkOtherMethod: "다른 방법으로 로그인",
  linkIssuedLoginFirst: "받으신 아이디와 비밀번호로 먼저 로그인해 주세요.",
  linkDone: "카카오 연결이 완료됐어요. 다음부터 카카오로 로그인할 수 있어요.",
  otherKakaoLinked:
    "이 계정에는 다른 카카오 계정이 연결되어 있어요. 마이페이지에서 연결을 해제한 뒤 다시 연결해 주세요.",
  // 4. 카카오 이메일 없음, 미인증, 무효
  emailUnverifiedTitle: "카카오 계정 이메일을 확인해 주세요",
  emailUnverifiedBody: [
    "카카오 계정에 인증된 이메일이 없어 카카오로 시작할 수 없어요.",
    "카카오 계정 설정에서 이메일을 인증한 뒤 다시 시도하거나, 이메일로 가입해 주세요.",
  ],
  close: "닫기",
  // 5. 이미 연결된 카카오로 가입을 시작함
  alreadySignedUp: "이미 가입된 계정이라 로그인했어요",
  // 6. 로그인 화면에서 온 미가입 카카오
  chooseMemberType:
    "카카오 인증이 끝났어요. 회원 유형을 선택하고 가입을 마무리해 주세요.",
  // 7. 이메일 로그인 실패에 붙이는 줄
  loginFailedHint:
    "카카오로 가입하셨다면 아래 카카오로 로그인을 이용해 주세요.",
  // 8. 마이페이지 카카오 연결 행
  rowLabel: "카카오 연결",
  rowLinked: "연결됨",
  rowNotLinked: "연결된 카카오 계정이 없어요",
  rowLink: "연결하기",
  rowUnlink: "연결 해제",
  kakaoOnlyPassword:
    "카카오로 로그인하는 계정이에요. 비밀번호는 비밀번호 찾기에서 정할 수 있어요.",
  // 8-1. 연결 결과
  linked: "카카오 연결이 완료됐어요.",
  // 8-2. 해제 확인
  unlinkTitle: "카카오 연결을 해제할까요?",
  unlinkBody:
    "해제하면 카카오로 로그인할 수 없어요. 다음부터는 이메일과 비밀번호로 로그인해 주세요.",
  cancel: "취소",
  unlinking: "해제 중...",
  unlinked: "카카오 연결을 해제했어요.",
  unlinkFailed: "연결 해제에 실패했어요. 잠시 후 다시 시도해 주세요.",
  // 8-3. 해제 막힘
  unlinkBlockedTitle: "카카오 연결을 해제할 수 없어요",
  unlinkBlockedBody:
    "지금은 카카오로만 로그인할 수 있어서, 해제하면 로그인할 방법이 없어요. 비밀번호 찾기에서 비밀번호를 먼저 정해 주세요.",
  findPassword: "비밀번호 찾기",
  // 10. 회원 탈퇴(안내 상자가 합니다체라 맞춘다)
  withdrawNotice: "※ 연결된 카카오 로그인도 함께 해제됩니다.",
  // 11. 실패, 취소
  cancelled: "카카오 로그인을 취소했어요.",
  failed: "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
  network: "연결 상태를 확인한 뒤 다시 시도해 주세요.",
};

/** 3. 본문 첫 줄. */
export function kakaoLinkBody(maskedEmail: string) {
  return `카카오 계정 이메일 ${maskedEmail}로 가입한 ${site.brandName} 계정이 있어요.`;
}

/** 8-1. 그 카카오가 다른 회원에게 이미 연결됨. */
export function kakaoLinkedToOther() {
  return `이 카카오 계정은 다른 ${site.brandName} 계정에 연결되어 있어요. 그 계정에서 연결을 해제한 뒤 다시 시도해 주세요.`;
}

/** 비밀번호 찾기 링크 글자. Login.tsx 와 같다. */
export function findPasswordLabel() {
  return site.findPasswordLabel;
}
