// 발급 계정 도메인의 둘 이상 파일이 쓰는 타입.

import type { designate } from "#api/_lib/premium/designationWrites.js";

/** 감사 로그에 남길 작업자. 지정 함수와 같은 모양이다. */
export type Actor = Parameters<typeof designate>[1];

export type MemberRole = "student" | "parent";
