import { describe, expect, it, vi } from "vitest";

// site.ts는 import.meta.env.VITE_SITE를 모듈 최상단에서 한 번 읽어 `site`를
// 확정한다 — 값을 바꿔 재검증하려면 매번 vi.resetModules() 후 동적 import로
// 모듈을 새로 평가해야 한다(vitest.config.ts test.env 기본값은 "winning").
async function loadSite(siteKey: string) {
  vi.stubEnv("VITE_SITE", siteKey);
  vi.resetModules();
  return import("@/config/site");
}

describe("site — winning", () => {
  it("brandName·로고 경로가 위닝에듀 정본이다", async () => {
    const { site } = await loadSite("winning");

    expect(site.brandName).toBe("위닝에듀");
    expect(site.logo.horizontal).toBe("/images/winning-logo-horizontal.svg");
    expect(site.logo.stacked).toBe("/images/winning-logo-stacked.svg");
  });

  it("homeUrl이 위닝에듀 주소다", async () => {
    const { site } = await loadSite("winning");

    expect(site.homeUrl).toBe("https://www.winningedu.com");
  });

  it("manifest 경로가 /site.webmanifest다", async () => {
    const { site } = await loadSite("winning");

    expect(site.manifest).toBe("/site.webmanifest");
  });

  it("favicon 4종(png96·apple-touch·ico·svg)을 모두 가진다", async () => {
    const { site } = await loadSite("winning");

    expect(site.favicon.png96).toBe("/favicon-96x96.png");
    expect(site.favicon.appleTouch).toBe("/apple-touch-icon.png");
    expect(site.favicon.ico).toBe("/favicon.ico");
    expect(site.favicon.svg).toBe("/favicon.svg");
  });

  it("company에 사업자 정보 전체 필드를 담는다", async () => {
    const { site } = await loadSite("winning");

    expect(site.company.supportTel).toBeUndefined();
    expect(site.company.supportEmail).toBeUndefined();
    expect(site.company.name).toBe("주식회사 위닝에듀");
    expect(site.company.ceo).toBe("강원석");
    expect(site.company.corpRegNo).toBe("180111-0161411");
    expect(site.company.bizRegNo).toBe("266-88-03449");
    expect(site.company.address).toBe(
      "(본점) 세종특별자치시 마음안1로 61, 404호",
    );
    expect(site.company.patentNo).toBe("10-3038224");
    expect(site.company.mailOrderNo).toBe("제2026-세종아름-0264호");
    expect(site.company.supportChannelLabel).toBe("카카오 채널 '위닝에듀'");
    expect(site.company.tel).toBe("010-3664-0081");
    expect(site.company.centerTel).toBe("051-902-0080");
    expect(site.company.kakao).toBe("winningedu_official");
    expect(site.company.kakaoChannelUrl).toBe("https://pf.kakao.com/_EfjwX");
    expect(site.company.naverBlogUrl).toBe("https://blog.naver.com/winningedu");
    expect(site.company.youtubeUrl).toBe(
      "https://www.youtube.com/@winningedu-100/shorts",
    );
    expect(site.company.instagramUrl).toBe(
      "https://www.instagram.com/winningedu.official/",
    );
    expect(site.company.naverClipUrl).toBe(
      "https://clip.naver.com/@winningedu",
    );
  });
});

describe("site — schoolmentor", () => {
  it("homeUrl이 스쿨멘토 주소다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.homeUrl).toBe("https://www.schoolmentor.kr");
  });

  it("brandName·로고 경로가 스쿨멘토 정본이다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.brandName).toBe("스쿨멘토");
    expect(site.logo.horizontal).toBe(
      "/images/schoolmentor-logo-horizontal.png",
    );
    expect(site.logo.stacked).toBe("/images/schoolmentor-logo-stacked.png");
  });

  it("manifest 경로가 /schoolmentor/site.webmanifest다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.manifest).toBe("/schoolmentor/site.webmanifest");
  });

  it("favicon은 /schoolmentor/ 경로 3종만 있고 svg는 없다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.favicon.png96).toBe("/schoolmentor/favicon-96x96.png");
    expect(site.favicon.appleTouch).toBe("/schoolmentor/apple-touch-icon.png");
    expect(site.favicon.ico).toBe("/schoolmentor/favicon.ico");
    expect(site.favicon.svg).toBeUndefined();
  });

  it("company는 필수 필드에 푸터용 특허번호와 사업 유형만 더하고 통신판매업, 연락처는 없고 푸터 고객센터 카카오 채널만 있다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.company.name).toBe("주식회사 위닝로직");
    expect(site.company.ceo).toBe("강원석");
    expect(site.company.corpRegNo).toBe("164711-0016571");
    expect(site.company.bizRegNo).toBe("783-81-04298");
    expect(site.company.address).toBe(
      "세종특별자치시 마음안1로 61, 404-B호 (고운동, 세종 리치먼드힐2 타운하우스)",
    );
    // 푸터 시안(운영위탁 줄)에 특허등록과 사업 유형이 들어가 추가한 필드다.
    expect(site.company.patentNo).toBe("10-3038224");
    expect(site.company.businessType).toBe("소프트웨어 사업자");
    // 푸터 고객센터는 위닝에듀처럼 카카오 채널 온라인고객센터이고 전화번호는 없다.
    expect(site.company.supportChannelLabel).toBe("카카오 채널 '스쿨멘토'");
    expect(site.company.supportTel).toBeUndefined();
    expect(site.company.supportEmail).toBe("official@winningedu.com");
    expect(site.company.mailOrderNo).toBeUndefined();
    expect(site.company.tel).toBeUndefined();
    expect(site.company.centerTel).toBeUndefined();
    expect(site.company.kakao).toBeUndefined();
    expect(site.company.naverBlogUrl).toBeUndefined();
    expect(site.company.youtubeUrl).toBeUndefined();
    expect(site.company.instagramUrl).toBeUndefined();
    expect(site.company.naverClipUrl).toBeUndefined();
  });
});

describe("site - 프리미엄 노출 플래그", () => {
  it("winning은 프리미엄을 노출한다", async () => {
    const { site } = await loadSite("winning");

    expect(site.features.premium).toBe(true);
  });

  it("schoolmentor는 프리미엄을 노출하지 않는다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.features.premium).toBe(false);
  });
});

describe("site - 콜멘토 노출 플래그", () => {
  it("winning은 콜멘토를 노출하고 schoolmentor는 닫는다", async () => {
    expect((await loadSite("winning")).site.features.callmentor).toBe(true);
    expect((await loadSite("schoolmentor")).site.features.callmentor).toBe(
      false,
    );
  });
});

describe("site - 서비스 이름 '위닝 ' 접두어 제거 플래그", () => {
  it("winning은 접두어를 유지하고 schoolmentor는 뺀다", async () => {
    expect((await loadSite("winning")).site.features.stripWinningPrefix).toBe(
      false,
    );
    expect(
      (await loadSite("schoolmentor")).site.features.stripWinningPrefix,
    ).toBe(true);
  });
});

describe("site - 이용안내 노출 플래그", () => {
  it("winning은 이용안내 화면을 닫고 schoolmentor는 연다", async () => {
    expect((await loadSite("winning")).site.features.usageGuide).toBe(false);
    expect((await loadSite("schoolmentor")).site.features.usageGuide).toBe(
      true,
    );
  });
});

describe("site - 교사, 기관관리자 이용약관 링크 플래그", () => {
  it("winning은 교사 약관 행이 없어 끄고 schoolmentor는 켠다", async () => {
    expect((await loadSite("winning")).site.features.teacherTerms).toBe(false);
    expect((await loadSite("schoolmentor")).site.features.teacherTerms).toBe(
      true,
    );
  });
});

describe("site - 배너 빈 상태 안내 플래그", () => {
  it("winning은 배너가 없으면 영역을 숨긴다(안내 문구 없음)", async () => {
    const { site } = await loadSite("winning");

    expect(site.features.bannerEmptyNotice).toBe(false);
  });

  it("schoolmentor는 배너가 없으면 안내 문구를 보여준다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.features.bannerEmptyNotice).toBe(true);
  });
});

describe("site - 숨길 프로그램 플래그", () => {
  it("env가 없으면 기본값은 빈 배열이다(두 사이트 모두)", async () => {
    vi.stubEnv("VITE_HIDDEN_PROGRAMS", "");

    expect((await loadSite("winning")).site.features.hiddenPrograms).toEqual(
      [],
    );
    expect(
      (await loadSite("schoolmentor")).site.features.hiddenPrograms,
    ).toEqual([]);
  });

  it("VITE_HIDDEN_PROGRAMS 쉼표 목록으로 덮어쓴다(공백, 모르는 키 무시)", async () => {
    vi.stubEnv("VITE_HIDDEN_PROGRAMS", " growth, nope ,inquiry");

    expect((await loadSite("winning")).site.features.hiddenPrograms).toEqual([
      "growth",
      "inquiry",
    ]);
    expect(
      (await loadSite("schoolmentor")).site.features.hiddenPrograms,
    ).toEqual(["growth", "inquiry"]);
  });
});

describe("site - 카카오 채널 주소", () => {
  it("스쿨멘토는 위닝과 다른 자체 카카오 채널 주소를 쓴다", async () => {
    const winning = (await loadSite("winning")).site;
    const schoolmentor = (await loadSite("schoolmentor")).site;

    expect(winning.company.kakaoChannelUrl).toBeTruthy();
    expect(schoolmentor.company.kakaoChannelUrl).toBe(
      "https://pf.kakao.com/_xfvZvX",
    );
    expect(schoolmentor.company.kakaoChannelUrl).not.toBe(
      winning.company.kakaoChannelUrl,
    );
  });
});

describe("site — 잘못된 VITE_SITE", () => {
  it("winning/schoolmentor가 아니면 throw한다", async () => {
    vi.stubEnv("VITE_SITE", "tokyo");
    vi.resetModules();

    await expect(import("@/config/site")).rejects.toThrow(
      /VITE_SITE 누락\/오류/,
    );
  });
});

describe("site - 학교 학생 가입 플래그", () => {
  it("winning은 기존 가입 흐름을 쓰고 schoolmentor는 학교 가입 흐름을 쓴다", async () => {
    expect((await loadSite("winning")).site.features.schoolSignup).toBe(false);
    expect((await loadSite("schoolmentor")).site.features.schoolSignup).toBe(
      true,
    );
  });
});

describe("site - 학적 셀프서비스 스위치", () => {
  it("두 사이트 모두 학적(반 입력, 수정요청, 고유코드)을 마이페이지에 보인다", async () => {
    const schoolmentor = await loadSite("schoolmentor");
    expect(schoolmentor.site.features.studentEnrollment).toBe(true);

    const winning = await loadSite("winning");
    expect(winning.site.features.studentEnrollment).toBe(true);
  });
});

describe("site - 본사 기관 관리 스위치", () => {
  it("두 사이트 모두 본사 기관 관리 화면(기관 상세, 전체 관리자)을 연다", async () => {
    expect((await loadSite("schoolmentor")).site.features.hqTenantAdmin).toBe(
      true,
    );
    expect((await loadSite("winning")).site.features.hqTenantAdmin).toBe(true);
  });
});

describe("site - 본사 대시보드 B2C 화면 스위치", () => {
  it("위닝만 B2C 회원 화면을 보이고 스쿨멘토는 숨긴다(분석 grill Q5 A11)", async () => {
    expect((await loadSite("winning")).site.features.hqB2cView).toBe(true);
    expect((await loadSite("schoolmentor")).site.features.hqB2cView).toBe(
      false,
    );
  });
});

describe("site - 홈 칼럼 섹션 제목", () => {
  it("두 사이트 모두 홈 섹션 제목은 칼럼-교육청소식이고 게시판 이름은 사이트별 그대로다", async () => {
    const winning = (await loadSite("winning")).site;
    const schoolmentor = (await loadSite("schoolmentor")).site;

    expect(winning.homeColumnTitle).toBe("칼럼-교육청소식");
    expect(schoolmentor.homeColumnTitle).toBe("칼럼-교육청소식");
    expect(winning.columnTitle).toBe("교육칼럼");
    expect(schoolmentor.columnTitle).toBe("칼럼-교육청소식");
  });
});

describe("site - 계획 8 사이트 설정 값(결정 107)", () => {
  it("스쿨멘토는 빈 게시판 문구를 갖고 칼럼 영상 등 위닝 전용 기능은 닫는다", async () => {
    const { site } = await loadSite("schoolmentor");

    expect(site.boardEmpty).toBe("작성된 글이 없어요");
    expect(site.features.columnVideo).toBe(true);
    expect(site.features.serviceStartNotice).toBe(true);
    expect(site.features.admissionResultsNotice).toBe(true);
    expect(site.features.goalZeroHourRecord).toBe(true);
    expect(site.features.diagnosisResume).toBe(true);
    expect(site.features.companyLocation).toBe(false);
    expect(site.features.footerSocialLinks).toBe(false);
    expect(site.features.signupTenantRequired).toBe(true);
  });

  it("위닝은 빈 게시판 문구가 없고 새 기능 스위치가 기존 동작 값이다", async () => {
    const { site } = await loadSite("winning");

    expect(site.boardEmpty).toBeUndefined();
    expect(site.features.columnVideo).toBe(true);
    expect(site.features.serviceStartNotice).toBe(false);
    expect(site.features.admissionResultsNotice).toBe(false);
    expect(site.features.goalZeroHourRecord).toBe(false);
    expect(site.features.diagnosisResume).toBe(false);
    expect(site.features.companyLocation).toBe(true);
    expect(site.features.footerSocialLinks).toBe(true);
    expect(site.features.signupTenantRequired).toBe(false);
  });
});
