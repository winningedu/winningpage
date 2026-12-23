// 표지 (22 r6-r7; judge-report R6 adds the 1p headline, radar and REPORT_BASIS).

import { copy } from "#core/diagnosis-v3/copy.js";
import { gradeLabel, schoolLabel } from "#core/diagnosis-v3/pages/p1.js";
import { sheetRows } from "#core/diagnosis-v3/sheet.js";
import type {
  CoverPage,
  Engine,
  Page1,
  Page4,
} from "#core/diagnosis-v3/types.js";

// 22 section rows (A only): "1p 요약" .. "12~15p 주차별 플래너" .. "16p 서비스 \u00b7 안내".
// No copy id holds page titles, so the section name is the title; a trailing
// "(중3 숨김)" note is not part of it (22 r70).
const TOC = sheetRows("22_리포트요소").flatMap((row) => {
  if (row.c.slice(1).some((v) => v !== null && v !== undefined)) return [];
  const found = String(row.c[0]).match(
    /^(\d+)(?:~(\d+))?p (.+?)(?: \((.+)\))?$/,
  );
  if (!found?.[1] || !found[3]) return [];
  const from = Number(found[1]);
  const to = Number(found[2] ?? found[1]);
  const title = found[3];
  // 22 r70 note "(중3 숨김)", 22 r7 "중3은 7페이지 제외"
  const hiddenForM3 = found[4] === "중3 숨김";
  return Array.from({ length: to - from + 1 }, (_, i) => ({
    page: from + i,
    title,
    hiddenForM3,
  }));
});

export function buildCover(engine: Engine, p1: Page1, p4: Page4): CoverPage {
  const { answers, context, scores } = engine;
  return {
    ...(context.studentName ? { studentName: context.studentName } : {}),
    gradeLabel: gradeLabel(answers),
    schoolTypeLabel: schoolLabel(answers),
    diagnosedAt: context.diagnosedAt,
    toc: TOC.filter((entry) => scores.track !== "M3" || !entry.hiddenForM3).map(
      ({ page, title }) => ({ page, title }),
    ),
    headline: p1.title,
    // PDF p1 marks the 22 r50 breaks in red, so the cover reuses the 4p stages
    stages: p4.cycle.stages,
    basis: copy("REPORT_BASIS"),
  };
}
