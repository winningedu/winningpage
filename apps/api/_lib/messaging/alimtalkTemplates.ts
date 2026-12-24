// 알림톡 템플릿 레지스트리.
//
// 왜 필요한가
//   apps/api/_lib/messaging/aligo.ts 는 인증번호 하나만 보낼 수 있었다, 템플릿 코드가
//   ALIGO_TEMPLATE_CODE 환경변수 **한 개**이고 본문도 buildAlimtalkMessage(code)
//   로 하드코딩돼 있었다. 승인된 템플릿이 4종 더 늘어나면서 그 구조로는 못 얹는다.
//
// 카카오 대조 규칙 — 이 파일에서 제일 중요한 것
//   카카오는 발송 본문을 **승인된 템플릿 원문과 글자 단위로 대조**한다. 고정
//   텍스트가 한 글자, 줄바꿈 하나, 공백 하나라도 다르면 발송이 거부된다.
//   그래서 아래 본문은 승인 문안을 그대로 옮긴 것이고, 변수 자리만 치환한다.
//   **템플릿을 알리고에서 수정하면 여기도 반드시 같이 고쳐야 한다.**
//
//   변수는 알리고에 키-값으로 넘기지 않는다 — 치환이 끝난 완성 문구를 보낸다
//   (기존 인증번호 발송과 같은 방식).
//
// 버튼(웹링크)
//   알리고는 button_1 에 JSON 문자열로 받는다. linkMo(모바일)·linkPc 둘 다
//   필요하고, 승인 시 등록한 주소와 **도메인이 일치해야** 한다.
//
//   ⚠️ 승인된 링크가 실제 앱 라우트와 다르다. 재심사에 며칠이 걸려서 앱 쪽에
//   리다이렉트를 만들어 맞췄다(apps/web/src/routes/alimtalkLinkRoutes.tsx). 그러니 여기
//   주소는 "실제 라우트"가 아니라 **승인된 주소 그대로**여야 한다 — 실제
//   라우트로 바꾸면 도메인·경로 대조에서 걸린다.
//
//   ⚠️ www 유무도 승인 문안 그대로다(리포트 2종은 www 있음). 임의로
//   통일하지 말 것. 가입 축하 템플릿은 2026-08-25 재심사에서 버튼을 뺐다.

import { resolveSiteConfig } from "@winning/core/sites/sites.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";

// 같은 repo 를 위닝과 스쿨멘토 두 Vercel 프로젝트로 배포한다. 스쿨멘토 템플릿은 위닝 승인본에서
// 브랜드와 도메인만 바꿔 따로 승인받으므로(원부 4절), 두 값만 사이트 값(brandName, homeUrl)에서 읽는다.
// 주소는 승인 문안에 쓰인 문자열이라 임의로 바꾸지 않는다.

/** 승인 문안의 브랜드 이름. */
export function siteBrand(): string {
  return siteConfigOrClosed().brandName;
}

/** 승인 문안의 사이트 주소. */
export function siteWww(): string {
  return siteConfigOrClosed().homeUrl;
}

export type AlimtalkButton = {
  name: string;
  linkType: "WL";
  linkTypeName: "웹링크";
  linkMo: string;
  linkPc: string;
};

export type AlimtalkTemplate = {
  /** 템플릿 코드가 담긴 환경변수 이름. */
  codeEnv: string;
  /** 알리고 subject_1 — 알림톡 목록에 뜨는 제목. */
  subject: string;
  /** 승인 문안에 변수를 채워 완성 본문을 만든다. */
  build: (vars: Record<string, string>) => string;
  /**
   * 알림톡 실패(카카오 미사용자 등) 시 대체 발송할 SMS 문구.
   * 90바이트를 넘으면 LMS 로 올라가 단가가 3배 이상이라 짧게 둔다.
   * 리포트처럼 본문이 긴 건 "링크를 보라"로 축약한다.
   * 없으면 failover 없이 알림톡만 보낸다.
   */
  smsFallback?: (vars: Record<string, string>) => string;
  /**
   * 발송 로그에 남기면 안 되는 변수 이름(임시 비밀번호 등). 로그와 meta 에는 (비공개)로 남는다.
   * 이런 템플릿은 SMS 대체 문자를 두지 않는다(문자로 비밀값이 나가지 않게).
   */
  secretVars?: string[];
  /** 웹링크 버튼(없으면 생략). */
  button?: (vars: Record<string, string>) => AlimtalkButton;
};

/** 변수 누락을 조용히 넘기지 않는다 — 빈 칸으로 발송되면 카카오 대조에서 걸린다. */
function v(vars: Record<string, string>, key: string): string {
  const value = vars[key];
  if (value === undefined || value === null || value === "") {
    throw new Error(`알림톡 변수 '${key}' 가 비어 있습니다.`);
  }
  return String(value);
}

function premiumButton(): AlimtalkButton {
  const url = resolveSiteConfig("winning", true).homeUrl;
  return {
    name: "위닝에듀 프리미엄 바로가기",
    linkType: "WL",
    linkTypeName: "웹링크",
    linkMo: url,
    linkPc: url,
  };
}

const templates = {
  // -------------------------------------------------------------------------
  // 기존 — 휴대폰 인증번호. 본문은 aligo.ts 가 계속 소유한다(이 레지스트리로
  // 옮기면 인증 경로까지 한 번에 흔들린다). 여기엔 키만 남겨 목록을 한눈에 본다.
  // -------------------------------------------------------------------------

  /**
   * 회원가입 축하 — 2,000원 할인 쿠폰 안내.
   *
   * 수신자는 **학부모 가입자만**이다(2026-08-25 회의 확정). 결제를 학부모가
   * 하고 쿠폰도 학부모-학생 쌍 단위로 쓰이기 때문이다. 발송 지점은
   * apps/api/_routes/account/signup-welcome.ts 하나뿐이며 학생 가입 폼에서는 부르지 않는다.
   *
   * ⚠️ 버튼이 없다. 원래 승인본에는 「쿠폰함 바로가기」 웹링크 버튼이 있었으나
   *   쿠폰함 화면을 만들지 않기로 하면서 **버튼을 뺀 문안으로 재심사**했다
   *   (2026-08-25). ALIGO_TPL_SIGNUP_COUPON 에는 그 재심사본 코드가 들어간다 —
   *   버튼을 되살리려면 알리고 템플릿부터 다시 손봐야 한다(본문·버튼이 승인본과
   *   어긋나면 카카오가 발송을 거부한다).
   *
   *   본문의 "쿠폰함에서 확인해 보세요"는 승인 문안 그대로다. 실제로 쿠폰이
   *   보이는 곳은 결제 화면의 쿠폰 선택(ParentCheckout)뿐이다.
   */
  signupCoupon: {
    codeEnv: "ALIGO_TPL_SIGNUP_COUPON",
    subject: "회원가입을 환영합니다",
    build: (vars) => `안녕하세요, ${v(vars, "고객명")}님.

위닝에듀 회원이 되신 것을 환영합니다.

감사한 마음을 담아 2,000원 할인 쿠폰을 발급해 드렸습니다. 지금 바로 쿠폰함에서 확인해 보세요!

쿠폰은 발급일로부터 6개월간 사용 가능하며, 유효기간이 지나면 자동으로 소멸됩니다.`,
    smsFallback: (vars) =>
      `[위닝에듀] ${v(vars, "고객명")}님, 가입 축하 2,000원 쿠폰이 발급되었습니다.`,
  },

  /** 일간 보고서 — 그날의 학습 현황. */
  dailyReport: {
    codeEnv: "ALIGO_TPL_DAILY_REPORT",
    subject: "일간 학습 보고서",
    build: (vars) => `안녕하세요, ${siteBrand()}입니다.

${v(vars, "학생명")} 학생의 ${v(vars, "월")}월 ${v(vars, "일")}일 학습 현황을 알려드립니다.

■ 목표 대비 오늘
이상적 학습 시간: ${v(vars, "이상목표시간")}
최소 학습 시간: ${v(vars, "최소목표시간")}
실제 학습 시간: ${v(vars, "실제학습시간")}
이상 목표 달성률 ${v(vars, "이상달성률")}%
최소 목표 달성률 ${v(vars, "최소달성률")}%

■ 오늘 완료
${v(vars, "오늘완료내용")}

■ 계획 달성
${v(vars, "전체계획수")}개 중 ${v(vars, "달성계획수")}개 달성

■ 오늘의 컨디션
${v(vars, "오늘컨디션")}

■ 학생 한마디
“${v(vars, "학생한마디")}”`,
    smsFallback: (vars) =>
      `[${siteBrand()}] ${v(vars, "학생명")} 학생의 ${v(vars, "월")}/${v(vars, "일")} 학습 현황을 알려드립니다.`,
  },

  /** 주간 리포트 — 발행 안내 + 리포트 링크. */
  weeklyReport: {
    codeEnv: "ALIGO_TPL_WEEKLY_REPORT",
    subject: "주간 학습 리포트",
    build: (vars) => `안녕하세요, ${siteBrand()}입니다.

${v(vars, "학생명")} 학생의 ${v(vars, "N월")}월 ${v(vars, "N주차")}주차 주간 학습 리포트가 발행되었습니다.

아래 버튼을 눌러 이번 주 학습 시간과 목표 달성 현황, 계획 실천 결과를 리포트에서 확인해 보세요.`,
    smsFallback: (vars) =>
      `[${siteBrand()}] ${v(vars, "학생명")} 학생의 주간 학습 리포트가 발행되었습니다.`,
    button: (vars) => ({
      name: "주간 리포트 확인하기",
      linkType: "WL",
      linkTypeName: "웹링크",
      // reportId 자리에는 그 주 월요일 YMD 를 넣는다 — 리포트는 저장되지 않고
      // 기간 키로 계산되기 때문이다(alimtalkLinkRoutes.tsx 주석 참고).
      linkMo: `${siteWww()}/services/goal/reports/weekly/${v(vars, "reportId")}`,
      linkPc: `${siteWww()}/services/goal/reports/weekly/${v(vars, "reportId")}`,
    }),
  },

  /** 월간 리포트 — 발행 안내 + 리포트 링크. */
  monthlyReport: {
    codeEnv: "ALIGO_TPL_MONTHLY_REPORT",
    subject: "월간 학습 리포트",
    build: (vars) => `안녕하세요, ${siteBrand()}입니다.

${v(vars, "학생명")} 학생의 ${v(vars, "N월")}월 월간 학습 리포트가 발행되었습니다.

아래 버튼을 눌러 이번 달 학습 시간과 목표 달성 현황, 계획 실천 결과를 리포트에서 확인해 보세요.`,
    smsFallback: (vars) =>
      `[${siteBrand()}] ${v(vars, "학생명")} 학생의 월간 학습 리포트가 발행되었습니다.`,
    button: (vars) => ({
      name: "월간 리포트 확인하기",
      linkType: "WL",
      linkTypeName: "웹링크",
      // 월간 키는 'YYYY-MM'.
      linkMo: `${siteWww()}/services/goal/reports/monthly/${v(vars, "reportId")}`,
      linkPc: `${siteWww()}/services/goal/reports/monthly/${v(vars, "reportId")}`,
    }),
  },
  /**
   * 성장설계 리포트 완료 안내(No.111). 수신자는 연결된 학부모.
   * 문안은 시안 651:4775 의 고정 문장을 옮겼다. 시안의 구성, 방향 일관성,
   * 먼저 할 일 줄은 변수 계약(학생이름, 발행일, 학생ID, 리포트ID)에 없어 넣지 않았다.
   * 버튼은 승인본 UO_3143 형식이다: 사이트 www 에 경로 변수 학생ID, 리포트ID.
   *
   * 카카오 템플릿 등록과 승인 전에는 발송이 실패 로그로 남는다.
   * ALIGO_TPL_GROWTH_REPORT_DONE 에 승인 코드가 들어가야 하고, 본문과 버튼은
   * 승인본과 글자 단위로 같아야 한다.
   */
  growthReportDone: {
    codeEnv: "ALIGO_TPL_GROWTH_REPORT_DONE",
    subject: "성장설계 리포트가 도착했어요",
    build: (vars) => `성장설계 리포트가 도착했어요

${v(vars, "학생이름")} 학생
지금까지의 활동을 분석해 남은 기간을 설계했어요.

발행일 ${v(vars, "발행일")}

성적 진단 항목은 학부모 화면에 보이지 않아요.`,
    smsFallback: (vars) =>
      `[${siteBrand()}] ${v(vars, "학생이름")} 학생의 성장설계 리포트가 도착했습니다.`,
    button: (vars) => ({
      name: "성장설계 리포트 보기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${siteWww()}/mypage/children/${v(vars, "학생ID")}/growth/${v(vars, "리포트ID")}`,
      linkPc: `${siteWww()}/mypage/children/${v(vars, "학생ID")}/growth/${v(vars, "리포트ID")}`,
    }),
  },

  /**
   * 선생님 계정 안내(원부 5절). 계정 발급과 임시 비밀번호 재발급에 같이 쓴다. 수신자는 선생님 본인.
   * 임시 비밀번호가 본문에 들어가므로 로그에는 가리고(secretVars), SMS 대체 문자는 두지 않는다.
   * 위닝 승인 제출본은 UO_3127, 스쿨멘토는 같은 본문에서 브랜드와 도메인만 바꾼다.
   */
  teacherAccount: {
    codeEnv: "ALIGO_TPL_TEACHER_ACCOUNT",
    subject: "계정 정보 안내",
    secretVars: ["임시비밀번호"],
    build: (vars) => `안녕하세요, ${v(vars, "이름")}님.
${siteBrand()} ${v(vars, "계정종류")} 계정 정보를 안내드립니다.

■ 소속: ${v(vars, "소속")}
■ 아이디: ${v(vars, "아이디")}
■ 임시 비밀번호: ${v(vars, "임시비밀번호")}

아래 버튼을 눌러 로그인한 뒤, 처음 로그인할 때 비밀번호를 새로 설정해 주세요.

※ 임시 비밀번호는 다른 사람에게 알려 주지 마세요.
※ 요청하지 않은 안내라면 소속 기관 관리자에게 문의해 주세요.`,
    button: () => ({
      name: "선생님 화면 바로가기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${siteWww()}/teacher`,
      linkPc: `${siteWww()}/teacher`,
    }),
  },

  /**
   * 스쿨멘토 학생 가입 안내(원부 6절, UO_3688). 수신자는 가입 때 인증한 학부모 번호.
   * @schoolmentor 채널에만 승인된 템플릿이라 브랜드와 주소를 사이트에 따라 바꾸지 않고 승인 문안 그대로 둔다.
   * 스쿨멘토 템플릿은 결제 자동 취소 안내만 대체 문자를 보낸다(전자상거래법 제15조 ②).
   */
  studentSignup: {
    codeEnv: "ALIGO_TPL_STUDENT_SIGNUP",
    subject: "스쿨멘토 학생 가입 안내",
    build: (vars) => `안녕하세요, 스쿨멘토입니다.

${v(vars, "학생이름")} 학생이 ${v(vars, "학교명")} 소속으로 스쿨멘토에 가입했습니다.

가입 시 입력한 학부모 연락처로 안내를 드립니다. 앞으로 목표관리 일간, 주간, 월간 리포트와 기관 공지가 이 번호로 전달됩니다.

수신을 원하지 않으시면 학생 마이페이지에서 학부모 연락처를 삭제하거나 고객센터로 문의해 주세요.`,
    button: () => ({
      name: "스쿨멘토 바로가기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: "https://www.schoolmentor.kr",
      linkPc: "https://www.schoolmentor.kr",
    }),
  },
  /**
   * 카카오 로그인 연결 안내(카카오 로그인 결정 18, 19, copy.md 9-1). 수신자는 회원 본인, 연결이 저장된 직후 보낸다.
   * 안내처는 두 사이트 모두 "메뉴의 온라인문의"이고 버튼은 없다. 위닝, 스쿨멘토 승인본을 따로 받는다(브랜드만 다르다).
   * 승인 전에는 ALIGO_TPL_KAKAO_LINKED 가 없어 실패 로그만 남는다.
   */
  kakaoLinked: {
    codeEnv: "ALIGO_TPL_KAKAO_LINKED",
    subject: "카카오 로그인이 연결되었습니다",
    build: (vars) => `안녕하세요, ${v(vars, "고객명")}님.
${siteBrand()} 계정에 카카오 로그인이 연결되었습니다.

■ 연결 일시: ${v(vars, "일시")}

이제 카카오로 바로 로그인할 수 있어요.

※ 본인이 연결한 게 아니라면 마이페이지에서 카카오 연결을 해제하고, 비밀번호 찾기로 비밀번호를 다시 설정한 뒤 메뉴의 온라인문의로 알려 주세요.`,
    smsFallback: () =>
      `[${siteBrand()}] 카카오 로그인이 연결되었습니다. 본인이 아니라면 온라인문의로 알려 주세요.`,
  },

  /** 카카오 로그인 연결 해제 안내(copy.md 9-2). 마이페이지 해제 직후 보낸다. 탈퇴로 끊기는 경우는 보내지 않는다. */
  kakaoUnlinked: {
    codeEnv: "ALIGO_TPL_KAKAO_UNLINKED",
    subject: "카카오 로그인 연결이 해제되었습니다",
    build: (vars) => `안녕하세요, ${v(vars, "고객명")}님.
${siteBrand()} 계정의 카카오 로그인 연결이 해제되었습니다.

■ 해제 일시: ${v(vars, "일시")}

다음부터는 이메일과 비밀번호로 로그인해 주세요.

※ 본인이 해제한 게 아니라면 비밀번호 찾기로 비밀번호를 다시 설정하고 메뉴의 온라인문의로 알려 주세요.`,
    smsFallback: () =>
      `[${siteBrand()}] 카카오 연결이 해제되었습니다. 본인이 아니라면 온라인문의로 알려 주세요.`,
  },

  // 아래 두 본문은 승인 문안이다(UO_6953, UO_6954, UO_6956, UO_6957, 2026-12-04 승인). 정본은 docs/알림톡-템플릿-원부.md
  // 2절 "9~12" 이고, 빈 줄까지 글자 단위로 같아야 한다.

  /** 온라인문의 답변 등록 안내. 작성자 본인 번호로 보낸다. */
  qnaAnswered: {
    codeEnv: "ALIGO_TPL_QNA_ANSWERED",
    subject: "문의 답변 안내",
    secretVars: ["고객명", "문의제목"],
    build: (vars) => `안녕하세요, ${v(vars, "고객명")}님.
${siteBrand()}에 남기신 문의에 답변이 등록되었습니다.

■ 문의 제목: ${v(vars, "문의제목")}
■ 답변 일시: ${v(vars, "답변일시")}

아래 버튼을 눌러 답변을 확인해 주세요.`,
    button: () => ({
      name: "답변 확인하기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${siteWww()}/online-inquiry`,
      linkPc: `${siteWww()}/online-inquiry`,
    }),
  },

  /** 새 문의 접수 안내. 온라인문의 관리 화면에서 고른 직원마다 그 직원 번호로 보낸다(app_settings consult_alert_recipient_ids). */
  consultReceived: {
    codeEnv: "ALIGO_TPL_CONSULT_RECEIVED",
    subject: "문의 접수 안내",
    secretVars: ["신청자명"],
    build: (vars) => `${siteBrand()}에 새 문의가 접수되었습니다.

■ 접수 경로: ${v(vars, "접수경로")}
■ 신청자: ${v(vars, "신청자명")}
■ 접수 일시: ${v(vars, "접수일시")}

관리자 화면에서 내용을 확인해 주세요.`,
    button: () => ({
      name: "관리자 화면 열기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${siteWww()}/admin`,
      linkPc: `${siteWww()}/admin`,
    }),
  },

  // 아래 두 본문은 원부 2절 "35~38" 승인 문안이다(2026-12-15 사용자 승인, 카카오 제출 전). 빈 줄까지 글자 단위로 같아야 한다.
  // 승인 코드가 환경변수에 들어가기 전에는 발송이 실패 로그로 남고, 결제와 환불 흐름은 그대로 간다.

  /**
   * 결제 자동 취소 안내(REV-02#1.14). 수신자는 결제한 사람이다.
   * 알림톡이 실패하면 대체 문자로 보낸다(전자상거래법 제15조 ② 통지 의무, 사용자 결정 2026-12-11).
   */
  paymentAutoCanceled: {
    codeEnv: "ALIGO_TPL_PAYMENT_AUTO_CANCELED",
    subject: "결제 자동 취소 안내",
    build: (vars) => `안녕하세요, ${v(vars, "고객명")}님.
${siteBrand()} 결제가 자동으로 취소되었습니다.

■ 주문명: ${v(vars, "주문명")}
■ 금액: ${v(vars, "금액")}
■ 취소 사유: ${v(vars, "취소사유")}
■ 환불 안내: ${v(vars, "환불안내")}

자세한 내용은 마이페이지 결제 내역에서 확인해 주세요.`,
    smsFallback: (vars) => `[${siteBrand()}] 결제 자동 취소 안내
${v(vars, "고객명")}님, ${siteBrand()} 결제가 자동으로 취소되었습니다.
주문명: ${v(vars, "주문명")}
금액: ${v(vars, "금액")}
취소 사유: ${v(vars, "취소사유")}
환불 안내: ${v(vars, "환불안내")}
결제 내역: ${siteWww()}/mypage?tab=payments`,
    button: () => ({
      name: "결제 내역 보기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${siteWww()}/mypage?tab=payments`,
      linkPc: `${siteWww()}/mypage?tab=payments`,
    }),
  },

  /** 환불 계좌 입력 요청(REV-02#1.15, REV-02-1#2.8). 수신자는 결제한 사람이다. 대체 문자는 없다. */
  refundAccountRequest: {
    codeEnv: "ALIGO_TPL_REFUND_ACCOUNT_REQUEST",
    subject: "환불 계좌 입력 요청",
    build: (vars) => `안녕하세요, ${v(vars, "고객명")}님.
${siteBrand()} 주문의 환불을 위해 환불 받을 계좌가 필요합니다.

■ 주문명: ${v(vars, "주문명")}
■ 환불 금액: ${v(vars, "환불금액")}
■ 요청 사유: ${v(vars, "요청사유")}

마이페이지 결제 내역에서 결제하신 분 명의의 계좌를 입력해 주세요.
학생이 결제한 주문은 학생 명의 계좌가 없으면 학부모 명의 계좌로도 받을 수 있습니다.`,
    button: () => ({
      name: "환불 계좌 입력하기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${siteWww()}/mypage?tab=payments`,
      linkPc: `${siteWww()}/mypage?tab=payments`,
    }),
  },
  // 프리미엄 알림 여섯 개(2026-12-24 승인 문안). 대체 문자는 없고 버튼 주소는 프리미엄 첫 화면이다.
  premiumDesignated: {
    codeEnv: "ALIGO_TPL_PREMIUM_DESIGNATED",
    subject: "위닝에듀 프리미엄 회원 지정 안내",
    build: (vars) => `안녕하세요, 위닝에듀 프리미엄입니다.

${v(vars, "학생명")} 학생이 위닝에듀 프리미엄 회원으로 지정되었습니다.

■ 이용 기간
${v(vars, "시작일")}부터 ${v(vars, "종료일")}까지

위닝에듀 계정으로 로그인해 이용하실 수 있습니다.`,
    button: premiumButton,
  },

  premiumEnding: {
    codeEnv: "ALIGO_TPL_PREMIUM_PERIOD_ENDING",
    subject: "위닝에듀 프리미엄 이용 종료 예정 안내",
    build: (vars) => `안녕하세요, 위닝에듀 프리미엄입니다.

${v(vars, "학생명")} 학생의 위닝에듀 프리미엄 이용 기간이 ${v(vars, "남은일수")}일 남았습니다.

■ 이용 종료일
${v(vars, "종료일")}

재등록 상담은 학생 계정의 MY서비스에서 요청하실 수 있습니다.`,
    button: premiumButton,
  },

  premiumGuide: {
    codeEnv: "ALIGO_TPL_PREMIUM_GUIDE",
    subject: "학교 안내문 등록 안내",
    build: (vars) => `안녕하세요, 위닝에듀 프리미엄입니다.

${v(vars, "학생명")} 학생의 ${v(vars, "서비스명")} 안내문이 등록되었습니다.

담당 컨설턴트가 안내문을 확인하고 준비를 시작합니다.`,
    button: premiumButton,
  },

  premiumReport: {
    codeEnv: "ALIGO_TPL_PREMIUM_REPORT",
    subject: "리포트 자료 등록 안내",
    build: (vars) => `안녕하세요, 위닝에듀 프리미엄입니다.

${v(vars, "학생명")} 학생의 ${v(vars, "리포트명")} 자료가 등록되었습니다.

위닝에듀 프리미엄에 로그인해 확인하실 수 있습니다.`,
    button: premiumButton,
  },

  premiumConsult: {
    codeEnv: "ALIGO_TPL_PREMIUM_CONSULT",
    subject: "상담 요청 접수 안내",
    build: (vars) => `안녕하세요, 위닝에듀 프리미엄입니다.

${v(vars, "학생명")} 학생이 상담을 요청했습니다.

■ 상담 항목
${v(vars, "상담항목")}

확인 후 학생에게 연락 부탁드립니다.`,
  },

  premiumConsultantChanged: {
    codeEnv: "ALIGO_TPL_PREMIUM_CONSULTANT_CHANGED",
    subject: "담당 컨설턴트 변경 안내",
    build: (vars) => `안녕하세요, 위닝에듀 프리미엄입니다.

${v(vars, "학생명")} 학생의 담당 컨설턴트가 ${v(vars, "컨설턴트명")} 컨설턴트로 변경되었습니다.`,
    button: premiumButton,
  },
} satisfies Record<string, AlimtalkTemplate>;

export type AlimtalkTemplateKey = keyof typeof templates;

// satisfies 만 쓰면 각 항목이 리터럴 타입으로 좁혀져 button 이 없는 템플릿
// (dailyReport)에서 `template.button` 접근이 컴파일 에러가 난다. 키 추론은
// 위 satisfies 로 살리고, 소비 시점 타입은 button 이 optional 인 공통
// AlimtalkTemplate 으로 넓혀서 내보낸다.
export const ALIMTALK_TEMPLATES: Record<AlimtalkTemplateKey, AlimtalkTemplate> =
  templates;
