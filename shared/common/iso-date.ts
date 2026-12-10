// 실존하는 달력 날짜(YYYY-MM-DD) 문자열 스키마. 가입 폼과 마이페이지 프로필이 함께 쓴다.

import { z } from "zod";

const INVALID = "입력한 내용을 확인해 주세요.";

export const isoDate = z.string({ error: INVALID }).refine(
  (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value // tz-literal-ok: Date.UTC 로 만든 날짜를 되돌려 YYYY-MM-DD 실존 여부만 본다(시간대 무관)
    );
  },
  { error: INVALID },
);
