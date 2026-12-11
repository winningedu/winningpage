import { describe, expect, it } from "vitest";
import {
  clicheDensity,
  containsUniversity,
  countByMode,
  countChars,
  ensureTerminalPunctuation,
  extractKeywords,
  extractNumbers,
  findPlanExpressions,
  hasMarkdown,
  normalizeNominalEndings,
  normalizeUniversity,
  splitSentences,
} from "#api/_lib/selfeval/text.js";

describe("splitSentences", () => {
  it("마침표, 물음표, 느낌표로 자르고 앞뒤 공백을 뗀다", () => {
    expect(splitSentences("첫 문장이다. 둘째인가? 셋째다!  ")).toEqual([
      "첫 문장이다.",
      "둘째인가?",
      "셋째다!",
    ]);
  });

  it("소수점은 경계로 보지 않는다", () => {
    expect(splitSentences("상관계수는 0.71이었다. 다음이다.")).toEqual([
      "상관계수는 0.71이었다.",
      "다음이다.",
    ]);
  });

  it("따옴표와 낫표 안의 문장 부호는 경계로 보지 않는다", () => {
    expect(splitSentences('그는 "될까? 된다." 라고 썼다. 끝이다.')).toEqual([
      '그는 "될까? 된다." 라고 썼다.',
      "끝이다.",
    ]);
    expect(splitSentences("「가설이다. 검증한다.」를 읽었다.")).toEqual([
      "「가설이다. 검증한다.」를 읽었다.",
    ]);
  });

  it("빈 조각은 버리고 줄바꿈도 공백으로 본다", () => {
    expect(splitSentences("")).toEqual([]);
    expect(splitSentences("가다...\n나다.")).toEqual(["가다...", "나다."]);
  });

  it("마침표 없는 끝 문장도 한 문장으로 센다", () => {
    expect(splitSentences("하나다. 둘")).toEqual(["하나다.", "둘"]);
  });
});

describe("글자 수", () => {
  it("공백 포함은 줄바꿈까지 세고 공백 제외는 모든 공백 문자를 뺀다", () => {
    const text = "가 나\n다\t라";
    expect(countChars(text)).toEqual({ withSpace: 7, withoutSpace: 4 });
    expect(countByMode(text, "with_space")).toBe(7);
    expect(countByMode(text, "without_space")).toBe(4);
  });
});

describe("extractNumbers", () => {
  it("정수, 소수, 퍼센트, 천단위, 단위 붙은 수를 중복 없이 세지 않고 그대로 뽑는다", () => {
    expect(
      extractNumbers(
        "0.71로 계산했고 12% 늘어 1,250명이 10일 동안 3개를 봤다. 10일",
      ),
    ).toEqual(["0.71", "12%", "1,250명", "10일", "3개", "10일"]);
  });

  it("조사는 수에 붙이지 않는다", () => {
    expect(extractNumbers("상관계수는 0.71이었다")).toEqual(["0.71"]);
  });
});

describe("clicheDensity", () => {
  it("상투어 횟수를 1000자당 밀도로 환산하고 소수 둘째 자리에서 반올림한다", () => {
    const text = `${"가".repeat(300)}성실 탁월 성실`;
    const r = clicheDensity(text, "with_space");
    expect(r.hits).toEqual(["탁월", "성실", "성실"]);
    // 3 / 308 * 1000 = 9.74
    expect(r.density).toBe(9.74);
  });

  it("글자 수가 0이면 밀도 0", () => {
    expect(clicheDensity("", "with_space")).toEqual({ density: 0, hits: [] });
  });
});

describe("대학 이름", () => {
  it("normalizeUniversity 는 공백과 끝의 대학교, 대학, 대를 뗀다", () => {
    expect(normalizeUniversity("서울 대학교")).toBe("서울");
    expect(normalizeUniversity("연세대")).toBe("연세");
    expect(normalizeUniversity("한양대학")).toBe("한양");
    expect(normalizeUniversity("KAIST")).toBe("KAIST");
  });

  it("containsUniversity 는 본문(공백 제거)에 정규화한 이름이 있으면 그 이름을 돌려준다", () => {
    expect(containsUniversity("나는 서울 대학교 에 간다", ["서울대학교"])).toBe(
      "서울대학교",
    );
    expect(containsUniversity("연세 대에서", ["고려대", "연세대학교"])).toBe(
      "연세대학교",
    );
  });

  it("없거나 빈 배열이면 null", () => {
    expect(containsUniversity("본문", ["서울대학교"])).toBeNull();
    expect(containsUniversity("서울대학교", [])).toBeNull();
    expect(containsUniversity("서울", [""])).toBeNull();
  });
});

describe("extractKeywords", () => {
  it("조사를 떼고 2글자 이상만 등장 순으로 중복 없이 돌려준다", () => {
    expect(
      extractKeywords("환율은 물가를 바꾸고 환율의 변동에서 물가가 움직인다"),
    ).toEqual(["환율", "물가", "바꾸고", "변동", "움직인다"]);
  });

  it("조사를 떼고 남은 글자가 한 글자면 버린다", () => {
    expect(extractKeywords("책을 읽고 수를 센다")).toEqual(["읽고", "센다"]);
  });

  it("minLength 를 바꿀 수 있다", () => {
    expect(extractKeywords("환율은 변동성이", 3)).toEqual(["변동성"]);
  });
});

describe("hasMarkdown", () => {
  it.each([
    "# 제목",
    "- 항목",
    "* 항목",
    "1. 항목",
    "문장 **강조** 이다",
    "`코드`",
    "[링크](http://a.b)",
  ])("%s 는 마크다운이다", (t) => {
    expect(hasMarkdown(t)).toBe(true);
  });

  it("줄 중간의 하이픈과 숫자 마침표는 마크다운이 아니다", () => {
    expect(hasMarkdown("A-B 비교 결과 0.71 이었다.\n다음 줄이다.")).toBe(false);
  });

  it("두 번째 줄 머리의 목록 표시도 잡는다", () => {
    expect(hasMarkdown("첫 줄\n- 둘째 줄")).toBe(true);
  });
});

describe("findPlanExpressions", () => {
  it("사전에 있는 계획 표현을 사전 순서로 중복 없이 돌려준다", () => {
    expect(
      findPlanExpressions("계획을 세움. 값을 비교할 것임. 계획을 세움."),
    ).toEqual(["계획을 세움", "할 것임"]);
  });

  it("공백이 달라도 찾고, 없으면 빈 배열이다", () => {
    expect(findPlanExpressions("발표할예정")).toEqual(["할 예정"]);
    expect(findPlanExpressions("값을 비교함.")).toEqual([]);
  });

  it("문장 끝이 고자 함 이면 고자 함 을 사전 표현 뒤에 돌려준다", () => {
    expect(findPlanExpressions("원인을 밝히고자 함.")).toEqual(["고자 함"]);
    expect(findPlanExpressions("원인을 밝히고자함.")).toEqual(["고자 함"]);
    expect(findPlanExpressions("원인을 밝히고자 함")).toEqual(["고자 함"]);
    expect(
      findPlanExpressions("값을 정리함. 원인을 밝히고자 함. 발표할 예정."),
    ).toEqual(["할 예정", "고자 함"]);
  });

  it("문장 중간의 고자 는 목적 표현이라 세지 않는다", () => {
    expect(findPlanExpressions("원인을 확인하고자 실험을 진행함.")).toEqual([]);
    expect(
      findPlanExpressions("원인을 밝히고자 함을 알림. 값을 비교함."),
    ).toEqual([]);
  });

  it("고자 함 이 여러 문장 끝에 있어도 한 번만 돌려준다", () => {
    expect(
      findPlanExpressions("원인을 밝히고자 함. 값을 비교하고자 함."),
    ).toEqual(["고자 함"]);
  });
});

describe("ensureTerminalPunctuation", () => {
  it("끝 부호가 없으면 마침표를 붙이고, 있으면 그대로 둔다", () => {
    expect(ensureTerminalPunctuation("값을 확인함")).toBe("값을 확인함.");
    expect(ensureTerminalPunctuation("값을 확인함  ")).toBe("값을 확인함.");
    for (const s of ["확인함.", "맞는가?", "대단함!"]) {
      expect(ensureTerminalPunctuation(s)).toBe(s);
    }
  });

  it("닫는 따옴표 뒤에서도 끝 부호를 판단한다", () => {
    expect(ensureTerminalPunctuation('"충분함."')).toBe('"충분함."');
    expect(ensureTerminalPunctuation('"충분함"')).toBe('"충분함".');
  });
});

describe("normalizeNominalEndings", () => {
  it("하였음과 했음 종결을 함으로 맞춘다(명세 No.52)", () => {
    expect(normalizeNominalEndings("변수를 통제하지 못하였음")).toBe(
      "변수를 통제하지 못함",
    );
    expect(normalizeNominalEndings("두 표본을 비교하였음.")).toBe(
      "두 표본을 비교함.",
    );
    expect(normalizeNominalEndings("값을 확인했음")).toBe("값을 확인함");
  });

  it("이미 함, 세움, 깨달음 으로 끝난 문장은 바꾸지 않는다", () => {
    for (const s of ["표본을 비교함.", "기준을 세움", "한계를 깨달음."]) {
      expect(normalizeNominalEndings(s)).toBe(s);
    }
  });

  it("어절 끝에서만 바꾼다", () => {
    expect(normalizeNominalEndings("비교하였음에도 같았음")).toBe(
      "비교하였음에도 같았음",
    );
    expect(normalizeNominalEndings("분석하였음, 정리했음")).toBe(
      "분석함, 정리함",
    );
  });
});
