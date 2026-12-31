// 사이트별 브랜드 데이터의 정본 — env(import.meta.env.VITE_SITE)에 의존하지 않는
// 순수 데이터만 담는다. vite.config.js(빌드타임, import.meta.env 사용 불가)와
// site.ts(런타임, env로 하나를 고른다) 양쪽이 이 파일을 공유한다.
import type { BoardBanner, GateableProgram } from "#core/sites/types.js";

export type SiteKey = "winning" | "schoolmentor";

export interface SiteConfig {
  key: SiteKey;
  brandName: string;
  // 화면 머리, 로그인 인사, 브라우저 탭에 보이는 사이트 이름. 리포트, 계정 안내, 주문명은 brandName을 쓴다.
  siteName: string;
  logo: { horizontal: string; stacked: string };
  favicon: { png96: string; appleTouch: string; ico: string; svg?: string };
  manifest: string;
  // 서비스 소개 화면의 브라우저 목업 주소창에 보일 사이트 주소.
  homeUrl: string;
  // 칼럼을 가져오는 원본 사이트 주소. 없으면 가져오기 라우트는 404 이고 버튼을 두지 않는다.
  columnSourceUrl?: string;
  // index.html의 meta description과 Open Graph 값. og:url과 og:image 절대 주소는 homeUrl에서 만든다.
  seo: { description: string; ogImage: string };
  // 칼럼 게시판의 사용자 노출 이름(제목, 홈 링크, 빈 안내).
  columnTitle: string;
  // 홈 칼럼 섹션의 제목. 게시판 이름(columnTitle)과 다를 수 있다.
  homeColumnTitle: string;
  // 게시판 목록이 비었을 때 보여줄 안내 문구(결정 107 1번). 없으면 화면의 기존 문구를 쓴다.
  boardEmpty?: string;
  // 고객안내 FAQ와 교육-정보안내 상단 배너. 없으면 배너 영역을 렌더하지 않는다.
  boardBanners?: { faq: BoardBanner; info: BoardBanner };
  // 홈 '새로운 소식' 두 목록의 제목, 건수, 빈 안내 문구(사 #33, #86, #88).
  news: {
    maxRows: number;
    companyTitle: string;
    noticeTitle: string;
    companyEmpty: string;
    noticeEmpty: string;
  };
  // 아이디 찾기 화면의 제목.
  findAccountTitle: string;
  // 학생이 발급하고 학부모가 입력하는 연결 코드의 이름. 학적 스위치와 별개다.
  linkCodeName: string;
  // 학생 내 정보 탭의 코드 줄 라벨.
  ownLinkCodeLabel: string;
  // 로그인 화면과 카카오 연결 화면의 비밀번호 찾기 링크 글자.
  findPasswordLabel: string;
  // 사이트별 기능 노출 스위치 - 화면마다 사이트 키를 비교하지 않고 이 값 하나로 판정한다.
  features: {
    // 프리미엄(컨설팅 프로그램 6종 + 프리미엄 이용 신청)의 메뉴, 카드, 라우트 노출 여부.
    premium: boolean;
    // 프리미엄 화면 틀(라우터, 헤더, 레이아웃, 로그인 배경)을 고를지. 빌드 값 VITE_PREMIUM_SITE가 켜지면 resolveSiteConfig가 덮어쓴다.
    premiumSite: boolean;
    // 결제 화면과 가격표로 보내는 버튼을 둘지(COM-019).
    checkout: boolean;
    // 이 사이트에서 가입을 받을지(COM-019).
    signup: boolean;
    // 콜멘토(메뉴, 라우트, 서비스 항목) 노출 여부.
    callmentor: boolean;
    // 화면 문구의 '위닝 ' 서비스 이름 접두어('위닝 수행평가' 등)와 '위닝 내부 기준'을 뺄지(결정 2).
    stripWinningPrefix: boolean;
    // 메뉴, 카드, 가격표, 라우트에서 숨길 신규 서비스(growth, selfeval, inquiry). 기본은 빈 배열(전부 노출).
    // 배포 환경별로는 site.ts가 VITE_HIDDEN_PROGRAMS로 덮어쓴다.
    hiddenPrograms: readonly GateableProgram[];
    // 홈 배너(큰 배너/작은 배너)가 노출 대상 없이 0건일 때 영역을 숨기지 않고 '배너가 없습니다' 안내를 보여줄지(기획 #26).
    bannerEmptyNotice: boolean;
    // B2B 메뉴 트리(목표성장서비스, 수행심화서비스, 입시정보, 고객안내)를 fallback으로 쓸지. false면 위닝 트리.
    b2bMenu: boolean;
    // 서비스 이용을 기관 계약과 기관별 한도로 관리할지. 켜면 서비스 막힘을 기관 설정 문구(결정 99)로 보여주고
    // 구매, 이용권 링크를 숨기며, 이용권 조정 대신 학생 이용 한도를 조정하고 만료 회원 삭제를 연다(결정 98.13).
    tenantServiceGate: boolean;
    // 학생 가입을 소속 확인 5단계(학교 가입)로 받을지. false면 위닝 가입 흐름.
    schoolSignup: boolean;
    // 마이페이지 학적(학급 직접 입력, 학년, 반, 번호 수정요청, 학생 고유코드)과 서비스 화면의 학년 고정(사 #40, #109, #110, #111).
    studentEnrollment: boolean;
    // 본사 관리자 화면의 기관 상세(기관 정보, 전체 관리자)와 목록 계약 열(5번 본사 관리 화면, 결정 102).
    hqTenantAdmin: boolean;
    // 본사 대시보드의 위닝 B2C 회원 구역(기관 없음, 기타 소속 회원 수, B2C DAU, MAU, 결제 요약, 분석 grill Q5 A11).
    hqB2cView: boolean;
    // 칼럼 영상(결정 107 3~6번).
    columnVideo: boolean;
    // 서비스 시작 안내(결정 107 8~10번).
    serviceStartNotice: boolean;
    // 입시 결과 안내(결정 107 14번).
    admissionResultsNotice: boolean;
    // 목표성장서비스 0시간 기록(결정 107 15번).
    goalZeroHourRecord: boolean;
    // 진단 이어하기(결정 107 17번).
    diagnosisResume: boolean;
    // 회사 소개의 Location(오시는 길) 구역 노출 여부(결정 107 19번).
    companyLocation: boolean;
    // 이용신청 > 이용안내 화면(/usage-guide: 안내서 뷰어와 도입 문의 폼)의 라우트 노출 여부.
    usageGuide: boolean;
    // 교사 콘솔 마이페이지의 교사, 기관관리자 이용약관(terms.teacher_service) 링크. 행이 있는 사이트만 켠다.
    teacherTerms: boolean;
    // 공용 푸터(SiteFooter)의 로고 줄에 SNS 아이콘 링크(카카오, 네이버, 유튜브, 인스타그램)를 보일지.
    footerSocialLinks: boolean;
    // 학부모 가입에서 소속코드를 필수로 받을지. 서버 설정 require_tenant_on_signup과 맞춘다.
    signupTenantRequired: boolean;
    // 문의 화면에 카카오톡 채팅 미리보기를 보일지.
    kakaoChatPreview: boolean;
    // 교사 콘솔의 담임 이외 화면과 엑셀에서 학생 이름을 가릴지(결정 8, 27, 41).
    consoleNameMasking: boolean;
    // 휴대폰 번호의 중복을 기관 안에서만 볼지. 켜면 한 번호에 기관이 다른 계정이 여럿일 수 있어 아이디 찾기가 계정마다 소속을 보여준다(결정 80).
    tenantScopedPhone: boolean;
    // 할인 쿠폰(마이페이지 쿠폰 탭, 가입 축하 쿠폰 안내)을 쓸지. 스쿨멘토에는 쿠폰이 없다(CPN-02#4, 결정 110).
    coupons: boolean;
    // 소속이 없는 학생을 기타 기관에 둘지. 켜면 학생은 소속 없음이 될 수 없고, 기타 소속 학생은 소속코드로 기관을 옮기며 반을 직접 정하지 않는다(결정 77, 96, 98).
    catchAllTenant: boolean;
  };
  // 공용 푸터(SiteFooter)의 사이트별 표시.
  footer: {
    // 회사 정보 위 브랜드 자리. 로고 이미지(alt는 brandName) 또는 글자.
    brand: { logo: string } | { text: string };
    // 첫 줄 앞에 흰 글씨로 붙는 운영 형태(예: 운영위탁). 없으면 그리지 않는다.
    operatorLabel?: string;
    copyright: string;
  };
  company: {
    name: string;
    ceo: string;
    corpRegNo: string;
    bizRegNo: string;
    address: string;
    patentNo?: string;
    // 스쿨멘토 푸터 운영위탁 줄의 사업 유형 문구(예: 소프트웨어 사업자). 없으면 그 조각을 그리지 않는다.
    businessType?: string;
    mailOrderNo?: string;
    supportChannelLabel?: string;
    // 푸터에 보이는 고객센터 전화번호. 없으면 그리지 않는다(tel, centerTel 과 달리 전화 상담 버튼은 켜지 않는다).
    supportTel?: string;
    // 푸터에 mailto 링크로 보이는 고객문의 이메일. 없으면 그리지 않는다.
    supportEmail?: string;
    tel?: string;
    centerTel?: string;
    kakao?: string;
    kakaoChannelUrl?: string;
    // 푸터 소셜 아이콘 URL. 값이 있는 것만 푸터에 렌더한다.
    naverBlogUrl?: string;
    youtubeUrl?: string;
    instagramUrl?: string;
    naverClipUrl?: string;
  };
}

export const SITES: Record<SiteKey, SiteConfig> = {
  winning: {
    key: "winning",
    brandName: "위닝에듀",
    siteName: "위닝에듀",
    logo: {
      horizontal: "/images/winning-logo-horizontal.svg",
      stacked: "/images/winning-logo-stacked.svg",
    },
    favicon: {
      png96: "/favicon-96x96.png",
      appleTouch: "/apple-touch-icon.png",
      ico: "/favicon.ico",
      svg: "/favicon.svg",
    },
    manifest: "/site.webmanifest",
    homeUrl: "https://www.winningedu.com",
    seo: {
      description:
        "위닝에듀는 학습진단, 목표관리, 수행평가, 성장설계, 자기평가, 심화탐구와 1:1 콜멘토링, 프리미엄 입시 컨설팅을 제공합니다. 데이터와 실적으로 증명하는 대한민국 대표 입시 컨설팅 플랫폼입니다.",
      ogImage: "/images/og/og-winning.png",
    },
    columnTitle: "교육칼럼",
    homeColumnTitle: "칼럼-교육청소식",
    news: {
      maxRows: 5,
      companyTitle: "회사소식",
      noticeTitle: "공지사항",
      companyEmpty: "등록된 회사소식이 없습니다.",
      noticeEmpty: "등록된 공지사항이 없습니다.",
    },
    footer: {
      brand: { logo: "/images/winning-logo-horizontal-white.svg" },
      copyright: "© All rights reserved.",
    },
    findAccountTitle: "아이디(이메일)를 찾아드려요",
    linkCodeName: "연결코드",
    ownLinkCodeLabel: "내 연결코드",
    findPasswordLabel: "비밀번호 찾기",
    features: {
      premium: true,
      premiumSite: false,
      checkout: true,
      signup: true,
      callmentor: true,
      stripWinningPrefix: false,
      hiddenPrograms: [],
      bannerEmptyNotice: false,
      b2bMenu: false,
      tenantServiceGate: false,
      schoolSignup: false,
      studentEnrollment: true,
      hqTenantAdmin: true,
      hqB2cView: true,
      columnVideo: true,
      serviceStartNotice: false,
      admissionResultsNotice: false,
      goalZeroHourRecord: false,
      diagnosisResume: false,
      companyLocation: true,
      usageGuide: false,
      teacherTerms: false,
      footerSocialLinks: true,
      signupTenantRequired: false,
      kakaoChatPreview: true,
      consoleNameMasking: false,
      tenantScopedPhone: false,
      coupons: true,
      catchAllTenant: false,
    },
    company: {
      name: "주식회사 위닝에듀",
      ceo: "강원석",
      corpRegNo: "180111-0161411",
      patentNo: "10-3038224",
      bizRegNo: "266-88-03449",
      mailOrderNo: "제2026-세종아름-0264호",
      address: "(본점) 세종특별자치시 마음안1로 61, 404호",
      tel: "010-3664-0081",
      centerTel: "051-902-0080",
      kakao: "winningedu_official",
      kakaoChannelUrl: "https://pf.kakao.com/_EfjwX",
      naverBlogUrl: "https://blog.naver.com/winningedu",
      youtubeUrl: "https://www.youtube.com/@winningedu-100/shorts",
      // 고객 지시: 인스타그램 주소가 전달되기 전까지 임시로 유튜브 쇼츠 주소를 쓴다.
      instagramUrl: "https://www.instagram.com/winningedu.official/",
      naverClipUrl: "https://clip.naver.com/@winningedu",
      supportChannelLabel: "카카오 채널 '위닝에듀'",
    },
  },
  schoolmentor: {
    key: "schoolmentor",
    brandName: "스쿨멘토",
    siteName: "스쿨멘토",
    logo: {
      horizontal: "/images/schoolmentor-logo-horizontal.png",
      stacked: "/images/schoolmentor-logo-stacked.png",
    },
    favicon: {
      png96: "/schoolmentor/favicon-96x96.png",
      appleTouch: "/schoolmentor/apple-touch-icon.png",
      ico: "/schoolmentor/favicon.ico",
    },
    manifest: "/schoolmentor/site.webmanifest",
    homeUrl: "https://www.schoolmentor.kr",
    columnSourceUrl: "https://www.winningedu.com",
    seo: {
      description:
        "스쿨멘토는 학습진단, 목표관리, 수행평가, 성장설계, 자기평가, 심화탐구를 한곳에서 제공하는 학습 플랫폼입니다. 학생 한 명, 한 명의 가능성을 데이터와 전문성으로 증명합니다.",
      ogImage: "/images/og/og-schoolmentor.png",
    },
    columnTitle: "칼럼-교육청소식",
    homeColumnTitle: "칼럼-교육청소식",
    boardEmpty: "작성된 글이 없어요",
    boardBanners: {
      faq: {
        src: "/images/faq-banner.png",
        alt: "궁금한 점, 여기서 바로 해결하세요",
        width: 2400,
        height: 720,
      },
      info: {
        src: "/images/info-banner.png",
        alt: "놓치면 안 될 교육 소식, 한곳에서 확인하세요",
        width: 2400,
        height: 720,
      },
    },
    news: {
      maxRows: 4,
      companyTitle: "공지-회사소개",
      noticeTitle: "교육-정보안내",
      companyEmpty: "작성된 글이 없어요",
      noticeEmpty: "작성된 글이 없어요",
    },
    footer: {
      brand: { text: "WINNING LOGIC" },
      operatorLabel: "운영위탁",
      copyright: "Copyright © WINNING LOGIC. All rights reserved.",
    },
    findAccountTitle: "이메일을 찾아드려요",
    linkCodeName: "학생 고유코드",
    ownLinkCodeLabel: "학생 고유코드",
    findPasswordLabel: "비밀번호를 잊으셨나요?",
    features: {
      premium: false,
      premiumSite: false,
      checkout: true,
      signup: true,
      callmentor: false,
      stripWinningPrefix: true,
      hiddenPrograms: [],
      bannerEmptyNotice: true,
      // 스쿨멘토는 서버를 거쳐 로그인한다(아이디 또는 이메일, 실패 횟수 잠금).
      b2bMenu: true,
      tenantServiceGate: true,
      schoolSignup: true,
      studentEnrollment: true,
      hqTenantAdmin: true,
      hqB2cView: false,
      columnVideo: true,
      serviceStartNotice: true,
      admissionResultsNotice: true,
      goalZeroHourRecord: true,
      diagnosisResume: true,
      companyLocation: false,
      usageGuide: true,
      teacherTerms: true,
      footerSocialLinks: false,
      signupTenantRequired: true,
      kakaoChatPreview: false,
      consoleNameMasking: true,
      tenantScopedPhone: true,
      coupons: false,
      catchAllTenant: true,
    },
    company: {
      name: "주식회사 위닝로직",
      ceo: "강원석",
      corpRegNo: "164711-0016571",
      bizRegNo: "783-81-04298",
      patentNo: "10-3038224",
      businessType: "소프트웨어 사업자",
      supportChannelLabel: "카카오 채널 '스쿨멘토'",
      supportEmail: "official@winningedu.com",
      address:
        "세종특별자치시 마음안1로 61, 404-B호 (고운동, 세종 리치먼드힐2 타운하우스)",
      // 스쿨멘토는 자체 카카오 채널 @schoolmentor 를 쓴다(결정 2026-11-26, 링크 확정 2026-12-11).
      kakaoChannelUrl: "https://pf.kakao.com/_xfvZvX",
    },
  },
};

// 프리미엄 사이트(vip)는 같은 빌드에서 아래 값만 덮어써 만든다. 1차는 콜멘토도 닫는다.
const PREMIUM_FEATURES: Partial<SiteConfig["features"]> = {
  premiumSite: true,
  checkout: false,
  signup: false,
  tenantServiceGate: true,
  premium: false,
  callmentor: false,
  coupons: false,
  kakaoChatPreview: false,
};

export function resolveSiteConfig(key: SiteKey, premium: boolean): SiteConfig {
  const base = SITES[key];
  if (!premium) return base;
  return {
    ...base,
    siteName: "위닝에듀 프리미엄",
    homeUrl: "https://vip.winningedu.com",
    features: { ...base.features, ...PREMIUM_FEATURES },
  };
}
