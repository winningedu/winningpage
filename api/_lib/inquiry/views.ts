// 심화탐구 뷰 변환(부록 A 공용 뷰 타입). DB 행을 받아 응답용 뷰로 바꾸는 순수 함수만 둔다.
// 응답 뷰 타입은 packages/shared/inquiry 의 zod 스키마에서 오고, 서버와 브라우저가 같은 계약을 쓴다.

import type { Tables } from "@winning/core/db/database.types.js";
import type {
  ArchivedItem,
  OpenItem,
  ReportsListItem,
} from "@winning/shared/inquiry/reports.js";
import {
  CHECKLIST,
  type ChecklistItem,
  DESIGN_FORBIDDEN,
  FIT_LABELS,
  LINK_KIND_LABELS,
  RELIABILITY_CHECK_NOTICE,
  RUBRIC,
  SECTIONS,
  type SectionMeta,
} from "#api/_lib/inquiry/constants.js";
import { extractActivityFields } from "#api/_lib/inquiry/extract.js";
import {
  parseGenerationState,
  screenStepFor,
} from "#api/_lib/inquiry/session.js";
import {
  countChars,
  countPlaceholders,
  normalizeSections,
  stripPlaceholders,
} from "#api/_lib/inquiry/submission.js";
import type {
  ActivityFields,
  Area,
  AssetKind,
  AssetRow,
  AssetView,
  DesignReport,
  DesignView,
  EvaluationReport,
  EvaluationView,
  FinalizePreview,
  Fit,
  GenerationState,
  GradeLabel,
  InterviewAnswers,
  LinkageType,
  LinkKind,
  RecordCandidate,
  RecordRow,
  Reliability,
  ReportRow,
  ScreenStep,
  SectionId,
  Semester,
  SessionRow,
  SessionStatus,
  SessionView,
  SubmissionLabel,
  SubmissionRow,
  SubmissionSections,
  SubmissionView,
  TopicDetail,
  TopicRow,
  TopicView,
} from "#api/_lib/inquiry/types.js";

interface ToDesignViewCtxArgs {
  topic: TopicView;
  primaryAsset: AssetView | null;
  reliability: Reliability;
  planItemTitle: string | null;
  stageLabel: string;
}

interface BuildFinalizePreviewArgs {
  topic: TopicView;
  area: Area;
  subject: string | null;
  activityName: string | null;
  primaryAsset: AssetView | null;
  evaluation: EvaluationView;
  planItemTitle: string | null;
  submissionSections: SubmissionSections;
  concepts: string[];
}

export function toSessionView(
  row: SessionRow,
  flags: { hasTopics: boolean; hasSubmissionDraft: boolean },
): SessionView {
  const { status } = row;
  return {
    id: row.id,
    status,
    currentStep: screenStepFor({
      status,
      selectedTopicId: row.selected_topic_id,
      designReportId: row.design_report_id,
      latestEvaluationId: row.latest_evaluation_id,
      hasSubmissionDraft: flags.hasSubmissionDraft,
      hasTopics: flags.hasTopics,
    }),
    gradeLabel: row.grade_label,
    semester: row.semester,
    career: row.career,
    area: row.area,
    subject: row.subject,
    activityName: row.activity_name,
    growthReportId: row.growth_report_id,
    planItemId: row.plan_item_id,
    replyPending: row.reply_pending,
    selectedTopicId: row.selected_topic_id,
    designReportId: row.design_report_id,
    latestEvaluationId: row.latest_evaluation_id,
    finalReportId: row.final_report_id,
    topicRoundCount: row.topic_round_count,
    evaluationCount: row.evaluation_count,
    generation: parseGenerationState(row.generation_state),
    lastActivityAt: row.last_activity_at,
    completedAt: row.completed_at,
  };
}

/** recordTopicById 는 activity_records.id 에서 topic 으로 가는 표다. */
export function toAssetView(
  row: AssetRow,
  recordTopicById: ReadonlyMap<string, string | null>,
): AssetView {
  const { kind } = row;
  const answers = kind === "interview" ? row.interview_answers : null;
  let summary: string | null = null;
  if (kind === "record" && row.activity_record_id) {
    summary = recordTopicById.get(row.activity_record_id) ?? null;
  } else if (kind === "interview") {
    summary = answers?.q1 ?? null;
  } else if (kind === "oneline") {
    summary = row.oneline_text;
  }
  return {
    id: row.id,
    kind,
    reliability: row.reliability,
    position: row.position,
    activityRecordId: row.activity_record_id,
    interviewAnswers: answers,
    gaps: row.gaps ?? [],
    onelineText: row.oneline_text,
    summary,
  };
}

export function toTopicView(row: TopicRow): TopicView {
  return {
    id: row.id,
    round: row.round,
    idx: row.idx,
    linkKind: row.link_kind,
    linkageType: row.linkage_type,
    fit: row.fit,
    selected: row.selected,
    detail: row.detail,
  };
}

export function toSubmissionView(row: SubmissionRow): SubmissionView {
  const sections = normalizeSections(row.sections);
  if (!sections)
    throw new Error(`inquiry_submissions ${row.id}: sections 형식 오류`);
  return {
    id: row.id,
    revision: row.revision,
    sections,
    counts: row.char_counts,
    strippedCounts: countChars(stripPlaceholders(sections)),
    placeholders: countPlaceholders(sections),
    isDraft: row.is_draft,
    updatedAt: row.updated_at,
  };
}

/** 설계 리포트 본문에 상수 부분(분량, 체크리스트, 평가 기준, 금지)을 조회 때 붙인다. */
export function toDesignView(
  row: ReportRow,
  ctx: ToDesignViewCtxArgs,
): DesignView {
  const { topic, primaryAsset } = ctx;
  const { detail } = topic;
  return {
    ...(row.sections as DesignReport),
    overview: {
      topicTitle: detail.title,
      subtitle: detail.subtitle,
      linkKindLabel: LINK_KIND_LABELS[topic.linkKind],
      startActivity: primaryAsset?.summary ?? detail.path.from,
      startGap:
        primaryAsset?.kind === "interview"
          ? (primaryAsset.gaps[0] ?? null)
          : null,
      question: detail.question,
      hypothesis1: detail.hypothesis1,
      hypothesis2: detail.hypothesis2,
      fit: topic.fit,
      fitLabel: FIT_LABELS[topic.fit],
      fitReason: detail.fitReason,
      stageLabel: ctx.stageLabel,
      planItemTitle: ctx.planItemTitle,
    },
    reliability: ctx.reliability,
    reliabilityNotice:
      ctx.reliability === "A" ? null : RELIABILITY_CHECK_NOTICE,
    lengths: [...SECTIONS],
    checklist: [...CHECKLIST],
    rubricPreview: RUBRIC.map((r) => ({
      id: r.id,
      label: r.label,
      maxScore: r.maxScore,
    })),
    forbidden: [...DESIGN_FORBIDDEN],
  };
}

/** 점수와 라벨은 컬럼이 있으면 컬럼을 따르고, 없으면 본문 값을 쓴다. */
export function toEvaluationView(
  row: ReportRow,
  submissionRevision: number,
): EvaluationView {
  const body = row.sections as EvaluationReport;
  return {
    ...body,
    total: row.score ?? body.total,
    label: row.label ?? body.label,
    id: row.id,
    revision: submissionRevision,
    createdAt: row.created_at,
  };
}

/** 확정 화면 미리보기. 7항목은 작성본에서 뽑고 빈 항목은 missing 으로 알린다. */
export function buildFinalizePreview(
  input: BuildFinalizePreviewArgs,
): FinalizePreview {
  const { topic, primaryAsset, evaluation } = input;
  const { fields, missing } = extractActivityFields({
    topicTitle: topic.detail.title,
    concepts: input.concepts,
    sections: input.submissionSections,
  });
  const start = primaryAsset?.summary ?? topic.detail.path.from;
  return {
    summary: {
      topic: topic.detail.title,
      area: input.area,
      subject: input.subject,
      activityName: input.activityName,
      linkage: `${start} (${LINK_KIND_LABELS[topic.linkKind]})`,
      concepts: input.concepts,
      limitation: fields.limitation,
      score: evaluation.total,
      label: evaluation.label,
      planItemTitle: input.planItemTitle,
    },
    fields,
    missing,
  };
}

/** 완료 세션 한 건. 선택 주제, 최신 평가, 완료 시각이 하나라도 없으면 null 이라 호출부가 거른다. */
export function toReportsListItem(
  session: SessionRow,
  topic: TopicRow | null,
  evaluation: ReportRow | null,
): ReportsListItem | null {
  if (!topic || !evaluation || !session.completed_at) return null;
  const view = toTopicView(topic);
  const body = evaluation.sections as EvaluationReport;
  return {
    sessionId: session.id,
    completedAt: session.completed_at,
    area: session.area,
    subject: session.subject,
    activityName: session.activity_name,
    topicTitle: view.detail.title,
    linkKind: view.linkKind,
    score: evaluation.score ?? body.total,
    label: evaluation.label ?? body.label,
  };
}

export function toOpenItem(
  session: SessionRow,
  currentStep: ScreenStep,
  topicTitle: string | null,
): OpenItem {
  return {
    sessionId: session.id,
    currentStep,
    area: session.area,
    subject: session.subject,
    activityName: session.activity_name,
    topicTitle,
    lastActivityAt: session.last_activity_at,
  };
}

export function toArchivedItem(
  session: SessionRow,
  topicTitle: string | null,
): ArchivedItem {
  const { terminal } = parseGenerationState(session.generation_state);
  return {
    sessionId: session.id,
    area: session.area,
    subject: session.subject,
    activityName: session.activity_name,
    topicTitle,
    lastActivityAt: session.last_activity_at,
    terminal: terminal
      ? { reason: terminal.reason, mode: terminal.mode }
      : null,
  };
}

export function toRecordCandidate(row: RecordRow): RecordCandidate {
  return {
    id: row.id,
    sourceProgram: row.source_program,
    status: row.status,
    gradeLabel: row.grade_label,
    semester: row.semester,
    subjectGroup: row.subject_group,
    subject: row.subject,
    topic: row.topic,
    concept: row.concept,
    limitation: row.limitation,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
  };
}

/** position 이 가장 작은 자산이 기본 출발 활동이다(No.40). 없으면 null. */
export function primaryAssetOf(assets: AssetView[]): AssetView | null {
  let best: AssetView | null = null;
  for (const asset of assets) {
    if (!best || asset.position < best.position) best = asset;
  }
  return best;
}

/** 설계 리포트 신뢰도는 기본 출발 활동의 값이다. 출발 활동이 없으면 가장 낮은 C 로 본다(§6 가정). */
export function primaryReliability(assets: AssetView[]): Reliability {
  return primaryAssetOf(assets)?.reliability ?? "C";
}
