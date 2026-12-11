// Engine assembly: every scoring module runs once here (scores layer), then
// the page builders turn the same results into 22_리포트요소 display text.

import { computeAdmission } from "#core/diagnosis-v3/admission.js";
import { judgeExamOps } from "#core/diagnosis-v3/examOps.js";
import { mbtiPage8, scoreMbti } from "#core/diagnosis-v3/mbti.js";
import { buildCover } from "#core/diagnosis-v3/pages/cover.js";
import { buildPage1 } from "#core/diagnosis-v3/pages/p1.js";
import { buildPage2, goalOf } from "#core/diagnosis-v3/pages/p2.js";
import { buildPage3 } from "#core/diagnosis-v3/pages/p3.js";
import { buildPage4 } from "#core/diagnosis-v3/pages/p4.js";
import { buildPage5 } from "#core/diagnosis-v3/pages/p5.js";
import { buildPage6 } from "#core/diagnosis-v3/pages/p6.js";
import { buildPage7 } from "#core/diagnosis-v3/pages/p7.js";
import { buildPage11 } from "#core/diagnosis-v3/pages/p11.js";
import { buildPage16 } from "#core/diagnosis-v3/pages/p16.js";
import { buildPlan, buildPlannerPages } from "#core/diagnosis-v3/plan.js";
import { buildPrescriptions } from "#core/diagnosis-v3/prescription.js";
import { scoreReliability } from "#core/diagnosis-v3/reliability.js";
import { scoreAreas } from "#core/diagnosis-v3/scoring.js";
import { recommendServices } from "#core/diagnosis-v3/services.js";
import { studentType } from "#core/diagnosis-v3/studentType.js";
import { judgeSubjects } from "#core/diagnosis-v3/subjects.js";
import {
  scoreTemperament,
  temperamentPage9,
  temperamentPage10,
} from "#core/diagnosis-v3/temperament.js";
import type {
  AdmissionResult,
  AreaCode,
  AreaScore,
  DiagnosisV3Answers,
  DiagnosisV3Context,
  DiagnosisV3Pages,
  DiagnosisV3Scores,
  Engine,
  ServicesResult,
  TemperamentResult,
} from "#core/diagnosis-v3/types.js";
import { scoreUrgency } from "#core/diagnosis-v3/urgency.js";

export function scoreEngine(
  answers: DiagnosisV3Answers,
  context: DiagnosisV3Context,
): Engine {
  const areas = scoreAreas(answers);
  const reliability = scoreReliability(answers);
  const track = areas.track;
  const pageScores = scoresOf(areas.page1.areas, areas.page2.areas);
  const allScores = scoresOf(
    areas.page1.areas,
    areas.page2.areas,
    areas.mind.areas,
  );
  const q20Item5 = answers.q20.items[4];
  if (q20Item5 === undefined) throw new Error("missing q20 item 5");
  const temperament = scoreTemperament({
    q23: answers.q23,
    track,
    q20Item5,
    exec: areas.page1.areas.P1_EXEC.score,
    recv: areas.mind.areas.MIND_RECV.score,
    reliability,
  });
  const admission = computeAdmission(answers, context);
  const services = recommendServices({
    grade: answers.q1,
    diagnosedAt: context.diagnosedAt,
    joinedAt: context.joinedAt,
    areaScores: allScores,
    q10: answers.q10 ?? [],
    q12: answers.q12 ?? [],
    q14: answers.q14 ?? [],
    counsel: temperament.counsel,
    reliability,
    excludedServices: context.excludedServices,
  });
  const examOps = judgeExamOps(answers);
  const plan = buildPlan({
    diagnosedAt: context.diagnosedAt,
    page1Order: areas.page1.order,
    page2Order: areas.page2.order,
    schedule: answers.q13,
    examOps,
    weekdayLoad: answers.q21.weekday,
  });
  const {
    factorLabels: _factorLabels,
    ranked: _ranked,
    ...temperamentScores
  } = temperament;
  const admissionScores: DiagnosisV3Scores["admission"] =
    admission.status === "COMPUTED"
      ? {
          status: admission.status,
          mode: admission.mode,
          grade9: admission.grade9,
          baseBand: admission.baseBand,
          probability: admission.probability,
          probabilityLow: admission.probabilityLow,
          probabilityHigh: admission.probabilityHigh,
          band: admission.band,
        }
      : admission;
  const scores: DiagnosisV3Scores = {
    ...areas,
    reliability,
    studentType: studentType(areas, reliability),
    goal: goalOf(answers),
    examOps,
    subjects: judgeSubjects(answers),
    temperament: temperamentScores,
    mbti: scoreMbti(answers.q22),
    admission: admissionScores,
    services: {
      scope: services.scope,
      ranked: services.ranked,
      counselPinned: services.counselPinned,
    },
    urgency: scoreUrgency({
      diagnosedAt: context.diagnosedAt,
      schedule: answers.q13,
      areaScores: pageScores,
    }),
    plan,
    prescriptions: buildPrescriptions({
      answers,
      track,
      areaScores: pageScores,
      plan,
    }),
  };
  return { answers, context, scores, temperament, admission, services };
}

/** 22_리포트요소 pages in report order; 7p is absent for M3 (22 r70). */
export function buildPages(engine: Engine): DiagnosisV3Pages {
  const { scores, answers, context } = engine;
  const p9 = temperamentPage9(
    engine.temperament,
    scores.reliability.temperament,
  );
  const p10 = temperamentPage10(engine.temperament, scores.reliability);
  const p1 = buildPage1(engine, p9.hero.name);
  const p4 = buildPage4(engine);
  const p7 = buildPage7(engine);
  const [p12, p13, p14, p15] = buildPlannerPages(
    scores.plan,
    context.diagnosedAt,
    answers.q13,
  );
  if (!p12 || !p13 || !p14 || !p15) throw new Error("need 4 planner pages");
  return {
    cover: buildCover(engine, p1, p4),
    p1,
    p2: buildPage2(engine),
    p3: buildPage3(engine),
    p4,
    p5: buildPage5(engine),
    p6: buildPage6(engine),
    ...(p7 ? { p7 } : {}),
    p8: mbtiPage8(
      answers.q22,
      scoresOf(scores.page1.areas, scores.page2.areas, scores.mind.areas),
    ),
    p9,
    p10,
    p11: buildPage11(engine, p10.methods),
    p12,
    p13,
    p14,
    p15,
    p16: buildPage16(engine),
  };
}

/** Area scores by code from one or more area groups. */
function scoresOf(
  ...groups: Readonly<Partial<Record<AreaCode, AreaScore>>>[]
): Partial<Record<AreaCode, number>> {
  return Object.fromEntries(
    groups
      .flatMap((group) => Object.entries(group))
      .map(([code, area]) => [code, area?.score]),
  );
}
