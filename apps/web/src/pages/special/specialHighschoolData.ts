import { SPECIAL_HS_TYPES } from "@winning/shared/board/admission-cases.js";

// 시안(2239:1559) 기반 탭 + 국제고(2026-08 웹서치 검증으로 부산국제고는 외고가
// 아니라 국제고로 확인되어 신설).
export const SPECIAL_HS_TABS = [
  { key: "all", label: "전체" },
  ...SPECIAL_HS_TYPES.map((type) => ({ key: type, label: type })),
];

export const SPECIAL_HS_DESCRIPTION =
  "강원석미래교육연구소 위닝에듀는 해운대 센텀 연구소와 화명센터가 운영되고 있으며 학생 개인에 맞춘 학습코칭으로 정확한 로드맵을 제시합니다. 1:1 학습코칭으로 내신 상승 프로그램을 제시, 성적향상을 이끌며 각 교과별 수행평가에서 진로.진학을 고려해 학생의 학업역량이 드러나는 탐구활동을 제시, 가이드하여 수시학생부종합의 합격 조건인 학교생활기록부의 차별성을 인정받고 있습니다";
