import { describe, expect, test } from "vitest";
import {
  AREA_LABELS,
  AREAS,
  assetInputSchema,
  evaluationViewSchema,
  generationFailureExtraSchema,
  INQUIRY_ERROR,
  sessionViewSchema,
  submissionSectionsSchema,
  topicViewSchema,
} from "#shared/inquiry/contract.js";

const SECTIONS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"] as const;

const sessionView = {
  id: "s1",
  status: "in_progress",
  currentStep: 2,
  gradeLabel: "고2",
  semester: 1,
  career: "의사",
  area: "subject",
  subject: "생명과학",
  activityName: null,
  growthReportId: null,
  planItemId: null,
  replyPending: false,
  selectedTopicId: null,
  designReportId: null,
  latestEvaluationId: null,
  finalReportId: null,
  topicRoundCount: 1,
  evaluationCount: 0,
  generation: {
    modes: {
      topic_recommendation: {
        status: "ok",
        attempts: 1,
        startedAt: null,
        finishedAt: null,
        issues: [],
      },
      design_report: {
        status: "pending",
        attempts: 0,
        startedAt: null,
        finishedAt: null,
        issues: [],
      },
      evaluation_report: {
        status: "pending",
        attempts: 0,
        startedAt: null,
        finishedAt: null,
        issues: [],
      },
    },
    terminal: null,
  },
  lastActivityAt: "2026-11-30T00:00:00.000Z",
  completedAt: null,
};

describe("심화탐구 계약 공통 층", () => {
  test("세션 뷰는 서버가 내리는 모양을 읽는다", () => {
    expect(sessionViewSchema.safeParse(sessionView).success).toBe(true);
  });

  test("세션 뷰는 모르는 상태값을 거절한다", () => {
    expect(
      sessionViewSchema.safeParse({ ...sessionView, status: "unknown" })
        .success,
    ).toBe(false);
  });

  test("주제 뷰의 idx 는 1, 2, 3 만 받는다", () => {
    const detail = {
      title: "t",
      subtitle: "s",
      question: "q",
      hypothesis1: "h1",
      hypothesis2: "h2",
      verifiability: "v",
      concepts: [],
      methodSteps: [],
      sourceCandidates: [],
      reason: "r",
      careerLink: "c",
      nextDirection: "n",
      path: { from: "a", via: "b", to: "c" },
      fitReason: null,
      followUpQuestions: [],
    };
    const topic = {
      id: "t1",
      round: 1,
      idx: 2,
      linkKind: "followup",
      linkageType: "direct",
      fit: "match",
      selected: false,
      detail,
    };
    expect(topicViewSchema.safeParse(topic).success).toBe(true);
    expect(topicViewSchema.safeParse({ ...topic, idx: 4 }).success).toBe(false);
  });

  test("작성본 8절은 모든 절을 요구한다", () => {
    const full = Object.fromEntries(SECTIONS.map((id) => [id, ""]));
    expect(submissionSectionsSchema.safeParse(full).success).toBe(true);
    expect(submissionSectionsSchema.safeParse({ I: "" }).success).toBe(false);
  });

  test("자산 입력은 kind 로 갈린다", () => {
    expect(
      assetInputSchema.safeParse({ kind: "oneline", text: "주제" }).success,
    ).toBe(true);
    expect(
      assetInputSchema.safeParse({ kind: "record", text: "x" }).success,
    ).toBe(false);
  });

  test("평가 뷰는 점수와 라벨을 요구한다", () => {
    expect(evaluationViewSchema.safeParse({ id: "e1" }).success).toBe(false);
  });

  test("생성 실패 extra 는 모든 멤버가 선택이다", () => {
    expect(generationFailureExtraSchema.safeParse({}).success).toBe(true);
    expect(
      generationFailureExtraSchema.safeParse({
        attempts: 2,
        terminal: true,
        issues: [{ code: "X", message: "m" }],
      }).success,
    ).toBe(true);
  });

  test("영역 상수와 라벨", () => {
    expect(AREAS).toEqual(["subject", "autonomy", "club", "career"]);
    expect(AREA_LABELS).toEqual({
      subject: "교과",
      autonomy: "자율",
      club: "동아리",
      career: "진로",
    });
  });

  test("도메인 problem code 는 키와 값이 같다", () => {
    for (const [key, value] of Object.entries(INQUIRY_ERROR)) {
      expect(value).toBe(key);
    }
  });
});
