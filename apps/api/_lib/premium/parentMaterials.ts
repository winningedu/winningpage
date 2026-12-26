// 계약 학부모의 자료 열람. 자료를 만든 때를 기간으로 넣어 DB 함수에 묻는다(RPT-005).
// 동의가 없으면 빈 목록이 아니라 403 이다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";
import type { PremiumMaterialSummary } from "@winning/shared/premium/rounds.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import {
  canParentView,
  filterParentVisible,
} from "#api/_lib/premium/parentView.js";
import type { Db } from "#api/_lib/types.js";

const at = (time: string) => ({ from: time, to: time });

/** 그 때의 자료를 볼 수 없는 학부모면 403. */
export async function assertParentMayView(
  db: Db,
  parentId: string,
  studentId: string,
  time = new Date().toISOString(),
): Promise<void> {
  if (await canParentView(db, parentId, studentId, at(time))) return;
  throw new ProblemError(
    403,
    "자녀의 자료를 볼 수 있는 동의가 없어요.",
    PROBLEM_CODE.FORBIDDEN,
  );
}

export async function parentVisibleMaterials(
  db: Db,
  parentId: string,
  studentId: string,
  materials: PremiumMaterial[],
): Promise<PremiumMaterial[]> {
  await assertParentMayView(db, parentId, studentId);
  return filterVisibleMaterials(db, parentId, studentId, materials);
}

/** 만든 때를 볼 수 있는 자료만. 지금의 열람 동의는 부르는 쪽이 먼저 본다. */
export function filterVisibleMaterials(
  db: Db,
  parentId: string,
  studentId: string,
  materials: PremiumMaterial[],
): Promise<PremiumMaterial[]> {
  return filterParentVisible(db, parentId, studentId, materials, (m) =>
    at(m.createdAt),
  );
}

/** 요약의 자료 수와 날짜를 목록에 보이는 자료(최신순)로 다시 센다. */
export function countVisible(
  summary: PremiumMaterialSummary,
  visible: PremiumMaterial[],
): PremiumMaterialSummary {
  return {
    ...summary,
    items: summary.items.map((item) => ({
      ...item,
      rounds: item.rounds.map((round) => {
        const mine = visible.filter(
          (m) => round.roundId !== null && m.roundId === round.roundId,
        );
        return {
          ...round,
          materialCount: mine.length,
          lastUploadedAt: mine[0]?.createdAt ?? null,
        };
      }),
    })),
  };
}
