// 프리미엄 자료함의 항목. item 은 DB(premium_rounds, premium_materials)와 알림, 감사 기록에 남는 값이다.
// 회차 번호는 rounds 의 순번(1부터)이고 값은 그 회차의 화면 이름이다.
// libraryOnly 항목은 자료함에는 나오고 정기 리포트 화면에는 나오지 않는다.

/** 안내문은 리포트 항목에 매이지 않아 이 값 하나를 쓴다. 알림에 "학교 안내문"으로 보인다. */
export const PREMIUM_GUIDE_ITEM = "학교";

export const PREMIUM_ITEMS = [
  {
    item: "내신결과 상담",
    name: "내신결과 상담",
    kind: "정기",
    rounds: [
      "1학기 중간고사 결과 상담",
      "1학기 기말고사 결과 상담",
      "2학기 중간고사 결과 상담",
      "2학기 기말고사 결과 상담",
    ],
    grade3Only: false,
    libraryOnly: false,
  },
  {
    item: "연간 성장결과",
    name: "연간 성장결과",
    kind: "정기",
    rounds: ["연간 성장결과"],
    grade3Only: false,
    libraryOnly: false,
  },
  {
    item: "수시카드 리포트",
    name: "수시카드 리포트",
    kind: "옵션",
    rounds: ["수시카드 리포트"],
    grade3Only: true,
    libraryOnly: false,
  },
  {
    item: "수시면접",
    name: "수시면접",
    kind: "옵션",
    rounds: ["수시면접"],
    grade3Only: true,
    libraryOnly: false,
  },
  {
    item: "자기소개서",
    name: "자기소개서(과기원, 사관학교)",
    kind: "옵션",
    rounds: ["자기소개서(과기원, 사관학교)"],
    grade3Only: true,
    libraryOnly: false,
  },
  {
    item: "미술활동보고서",
    name: "미술활동보고서",
    kind: "옵션",
    rounds: ["미술활동보고서"],
    grade3Only: false,
    libraryOnly: false,
  },
  {
    item: "첨삭 결과",
    name: "첨삭 결과",
    kind: "정기",
    rounds: ["첨삭 결과"],
    grade3Only: false,
    libraryOnly: true,
  },
] as const;
