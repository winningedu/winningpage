// 요청 바디 고정 검증.
//
// Gemini 형식 요청을 `generateWithRetry`(AI SDK)로 보내고, 전역 fetch 를 가로채
// 실제로 나가는 REST 바디를 여기 적은 기대 바디와 비교한다. 스키마는 JSON Schema
// 형식(`responseJsonSchema`)으로 나가므로 원본(Gemini 형식)과 같은 정규형으로 바꿔
// 의미를 비교한다.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateWithRetry } from "#api/_lib/ai/gemini.js";
import { ADVICE_RESPONSE_SCHEMA } from "#api/_lib/goal/advice.js";
import { EXTRACTION_RESPONSE_SCHEMA } from "#api/_lib/growth/intake/extraction.js";
import { STEP_RESPONSE_SCHEMAS } from "#api/_lib/growth/report/prompts.js";
import { RESPONSE_SCHEMAS } from "#api/_lib/inquiry/prompts.js";
import {
  DESIGN_GENERATION_DEFAULTS,
  DESIGN_REPORT_SCHEMA,
  EVALUATION_REPORT_SCHEMA,
  TOPIC_GENERATION_DEFAULTS,
  TOPIC_RECOMMENDATION_SCHEMA,
} from "#api/_lib/performance/prompts.js";
import { ANALYSIS_FIELDS } from "#api/_lib/selfeval/constants.js";
import {
  buildAnalyzePrompt,
  buildVerifyPrompt,
  buildWritePrompt,
} from "#api/_lib/selfeval/prompts.js";

type Body = Record<string, unknown> & {
  contents?: Array<{ role?: string; parts: unknown[] }>;
  systemInstruction?: { parts: Array<{ text: string }> };
  generationConfig?: Record<string, unknown>;
};

const fetchMock = vi.fn();

function okResponse() {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: { parts: [{ text: "{}" }], role: "model" },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 1, totalTokenCount: 1 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function lastBody(): Body {
  const init = fetchMock.mock.calls.at(-1)?.[1] as RequestInit;
  return JSON.parse(String(init.body));
}

type Request = Parameters<typeof generateWithRetry>[0];

/** 요청을 보내고 실제로 나간 바디를 돌려준다. */
async function send(request: Request): Promise<Body> {
  await generateWithRetry(request, 0);
  return lastBody();
}

type Canonical = {
  type: string | undefined;
  nullable: boolean;
  properties?: Array<[string, Canonical]>;
  items?: Canonical;
  required?: string[];
  enum?: unknown[];
  pattern?: unknown;
  minItems?: number;
  maxItems?: number;
  description?: unknown;
  format?: unknown;
};

/**
 * 두 형식의 스키마를 같은 정규형으로 바꾼다. type 은 소문자, nullable 은 불리언,
 * properties 는 생성 순서(propertyOrdering 이 있으면 그 순서, 없으면 키 순서)의 배열이다.
 */
function canonical(node: Record<string, unknown>): Canonical {
  const rawType = node.type;
  const types = (Array.isArray(rawType) ? rawType : [rawType])
    .filter((t) => t != null)
    .map((t) => String(t).toLowerCase());
  const result: Canonical = {
    type: types.find((t) => t !== "null"),
    nullable: node.nullable === true || types.includes("null"),
  };
  const props = node.properties as
    | Record<string, Record<string, unknown>>
    | undefined;
  if (props) {
    const ordering = node.propertyOrdering as string[] | undefined;
    const keys = ordering ?? Object.keys(props);
    result.properties = keys.map((key) => [
      key,
      canonical(props[key] as Record<string, unknown>),
    ]);
  }
  if (node.items) {
    result.items = canonical(node.items as Record<string, unknown>);
  }
  if (node.required) result.required = [...(node.required as string[])];
  if (node.enum) result.enum = [...(node.enum as unknown[])];
  if (node.pattern !== undefined) result.pattern = node.pattern;
  if (node.minItems !== undefined) result.minItems = Number(node.minItems);
  if (node.maxItems !== undefined) result.maxItems = Number(node.maxItems);
  if (node.description !== undefined) result.description = node.description;
  if (node.format !== undefined) result.format = node.format;
  return result;
}

/** user 역할 한 턴의 contents. */
function userTurn(...parts: unknown[]) {
  return [{ role: "user", parts }];
}

/** 나간 스키마가 원본 스키마와 같은 뜻인지 확인한다. */
function expectSameSchema(sent: unknown, source: unknown) {
  expect(canonical(sent as Record<string, unknown>)).toEqual(
    canonical(source as Record<string, unknown>),
  );
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => okResponse());
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("대표 요청 4종의 바디", () => {
  it("주제 추천 구조화 출력", async () => {
    const body = await send({
      model: "gemini-2.5-flash",
      contents: "고1 국어 수행평가 주제를 추천해 주세요.",
      config: {
        systemInstruction: "너는 수행평가 주제 추천 도우미다.",
        temperature: TOPIC_GENERATION_DEFAULTS.temperature,
        maxOutputTokens: TOPIC_GENERATION_DEFAULTS.maxOutputTokens,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseSchema: TOPIC_RECOMMENDATION_SCHEMA,
      },
    });
    expect(body).toEqual({
      contents: userTurn({
        text: "고1 국어 수행평가 주제를 추천해 주세요.",
      }),
      systemInstruction: {
        parts: [{ text: "너는 수행평가 주제 추천 도우미다." }],
      },
      generationConfig: {
        temperature: TOPIC_GENERATION_DEFAULTS.temperature,
        maxOutputTokens: TOPIC_GENERATION_DEFAULTS.maxOutputTokens,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseJsonSchema: expect.any(Object),
      },
    });
    const sentSchema = body.generationConfig?.responseJsonSchema as {
      properties: { topics: { items: { properties: object } } };
    };
    expectSameSchema(sentSchema, TOPIC_RECOMMENDATION_SCHEMA);
    expect(Object.keys(sentSchema.properties.topics.items.properties)).toEqual(
      TOPIC_RECOMMENDATION_SCHEMA.properties.topics.items.propertyOrdering,
    );
  });

  it("설계 리포트 구조화 출력", async () => {
    const body = await send({
      model: "gemini-2.5-flash",
      contents: "설계 리포트를 써 주세요.",
      config: {
        systemInstruction: "설계 리포트 시스템",
        temperature: DESIGN_GENERATION_DEFAULTS.temperature,
        maxOutputTokens: DESIGN_GENERATION_DEFAULTS.maxOutputTokens,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseSchema: DESIGN_REPORT_SCHEMA,
      },
    });
    expect(body).toEqual({
      contents: userTurn({ text: "설계 리포트를 써 주세요." }),
      systemInstruction: { parts: [{ text: "설계 리포트 시스템" }] },
      generationConfig: {
        temperature: DESIGN_GENERATION_DEFAULTS.temperature,
        maxOutputTokens: DESIGN_GENERATION_DEFAULTS.maxOutputTokens,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseJsonSchema: expect.any(Object),
      },
    });
    expectSameSchema(
      body.generationConfig?.responseJsonSchema,
      DESIGN_REPORT_SCHEMA,
    );
  });

  it("비전 2장", async () => {
    const images = [
      { inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" } },
      { inlineData: { mimeType: "image/jpeg", data: "/9j/4AAQSkZJRg==" } },
    ];
    const body = await send({
      model: "gemini-2.5-flash",
      contents: [...images, { text: "두 장을 읽어 주세요." }],
      config: {
        systemInstruction: "안내문 추출",
        temperature: 0.25,
        maxOutputTokens: 4400,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    expect(body).toEqual({
      contents: userTurn(...images, { text: "두 장을 읽어 주세요." }),
      systemInstruction: { parts: [{ text: "안내문 추출" }] },
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 4400,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
  });

  it("평문", async () => {
    const body = await send({
      model: "gemini-2.5-flash",
      contents: "평문으로 답해 주세요.",
      config: {
        systemInstruction: "평문 시스템",
        temperature: 0.35,
        maxOutputTokens: 1800,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    expect(body).toEqual({
      contents: userTurn({ text: "평문으로 답해 주세요." }),
      systemInstruction: { parts: [{ text: "평문 시스템" }] },
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 1800,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
  });
});

describe("빈 systemInstruction", () => {
  it("빈 지시문을 싣지 않는다", async () => {
    const body = await send({
      model: "gemini-2.5-flash",
      contents: "본문",
      config: { systemInstruction: "", temperature: 0.35 },
    });
    expect(body).toEqual({
      contents: userTurn({ text: "본문" }),
      generationConfig: { temperature: 0.35 },
    });
  });
});

const record = {
  id: "a1",
  sourceProgram: "performance" as const,
  status: "confirmed" as const,
  gradeLabel: "고1" as const,
  semester: 1 as const,
  subjectGroup: null,
  subject: "수학",
  topic: "이차함수 꼭짓점 탐구",
  concept: "판별식",
  method: "그래프 프로그램 사용",
  result: "폭이 좁아짐",
  limitation: "정수 계수만",
  numbers: [],
  sources: [],
  createdAt: "2026-01-01",
};

function emptyAnalysis() {
  const values = Object.fromEntries(ANALYSIS_FIELDS.map((f) => [f, ""]));
  const sources = Object.fromEntries(ANALYSIS_FIELDS.map((f) => [f, "empty"]));
  return { values, sources, conflicts: [] } as never;
}

const SCHEMAS: Array<[string, Record<string, unknown>]> = [
  ["수행평가 주제 추천", TOPIC_RECOMMENDATION_SCHEMA],
  ["수행평가 설계 리포트", DESIGN_REPORT_SCHEMA],
  ["수행평가 평가 리포트", EVALUATION_REPORT_SCHEMA],
  ["목표관리 조언", ADVICE_RESPONSE_SCHEMA],
  ["성장 추출", EXTRACTION_RESPONSE_SCHEMA as Record<string, unknown>],
  ...Object.entries(STEP_RESPONSE_SCHEMAS).map(
    ([step, schema]): [string, Record<string, unknown>] => [
      `성장설계 단계 ${step}`,
      schema as Record<string, unknown>,
    ],
  ),
  ...Object.entries(RESPONSE_SCHEMAS).map(
    ([mode, schema]): [string, Record<string, unknown>] => [
      `심화탐구 ${mode}`,
      schema as Record<string, unknown>,
    ],
  ),
  [
    "자기평가서 analyze",
    buildAnalyzePrompt({
      record,
      area: "subject",
      subject: "수학",
      activityName: "탐구",
    }).responseSchema,
  ],
  [
    "자기평가서 write",
    buildWritePrompt({
      core: {
        activityName: "탐구",
        activityId: "a1",
        sourceType: "P",
        analysis: emptyAnalysis(),
      },
      supports: [],
      memos: [],
      area: "subject",
      subject: "수학",
      activityName: null,
      schoolPrompt: "동기를 쓰시오",
      promptKeywords: [],
      teacherNote: null,
      targetChars: 800,
      mode: "without_space",
      career: { career: null, department: null },
      growth: null,
    }).responseSchema,
  ],
  [
    "자기평가서 verify",
    buildVerifyPrompt({
      text: "본문",
      sentences: [],
      schoolPrompt: "동기를 쓰시오",
      promptKeywords: [],
      teacherNote: null,
      coreTerms: { concepts: [], roles: [], sources: [] },
      supportNames: [],
      linkTargets: [],
      growth: null,
    }).responseSchema,
  ],
];

describe("저장소의 응답 스키마 전부가 같은 뜻으로 나간다", () => {
  it.each(SCHEMAS)("%s", async (_name, schema) => {
    const body = await send({
      model: "gemini-2.5-flash",
      contents: "본문",
      config: {
        systemInstruction: "시스템",
        temperature: 0.3,
        maxOutputTokens: 2048,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseSchema: schema,
      },
    });
    expect(body).toEqual({
      contents: userTurn({ text: "본문" }),
      systemInstruction: { parts: [{ text: "시스템" }] },
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 2048,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: "application/json",
        responseJsonSchema: expect.any(Object),
      },
    });
    expectSameSchema(body.generationConfig?.responseJsonSchema, schema);
  });
});
