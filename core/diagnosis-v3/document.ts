// Runtime shape of the v3 diagnosis report stored in diagnosis_reports.payload
// (DiagnosisV3Document: machine scores + render pages). The TS types in
// types.ts are z.output of these schemas, so the type and the check cannot drift.
// Readers parse a stored payload with diagnosisV3DocumentSchema instead of casting.

import { z } from "zod";
import {
  MIND_CODES,
  P1_CODES,
  P2_CODES,
  SERVICE_CODES,
  TEMP_DIMS,
  TEMP_FACTORS,
  TRACK_CODES,
} from "#core/diagnosis-v3/codes.js";
import { SCHEMA_VERSION } from "#core/diagnosis-v3/version.js";

const obj = <S extends z.ZodRawShape>(shape: S) => z.object(shape).readonly();
const list = <T extends z.ZodType>(item: T) => z.array(item).readonly();
const pair = <T extends z.ZodType>(item: T) => z.tuple([item, item]).readonly();

// ---------------------------------------------------------------------------
// Codes
// ---------------------------------------------------------------------------

const trackCodeSchema = z.enum(TRACK_CODES);
const p1CodeSchema = z.enum(P1_CODES);
const p2CodeSchema = z.enum([...P2_CODES.M3, ...P2_CODES.H12, ...P2_CODES.H3]);
const mindCodeSchema = z.enum(MIND_CODES);
const areaCodeSchema = z.union([p1CodeSchema, p2CodeSchema, mindCodeSchema]);
const tempDimSchema = z.enum(TEMP_DIMS);
const tempFactorSchema = z.enum(TEMP_FACTORS);
const serviceCodeSchema = z.enum(SERVICE_CODES);

export const likertSchema = z.literal([0, 1, 2, 3, 4]);
export const subjectCodeSchema = z.enum(["KOR", "MATH", "ENG", "SOC", "SCI"]);
export const middleSubjectCodeSchema = z.enum([
  ...subjectCodeSchema.options,
  "HISTORY",
]);
export const mockSubjectCodeSchema = z.enum([
  ...subjectCodeSchema.options,
  "HIST",
]);
export const eventKindSchema = z.enum(["EXAM", "PERF", "MOCK", "APPLY", "ETC"]);
export const mbtiTypeSchema = z.enum([
  "ISTJ",
  "ISFJ",
  "ISTP",
  "ISFP",
  "INTJ",
  "INFJ",
  "INTP",
  "INFP",
  "ESTP",
  "ESFP",
  "ESTJ",
  "ESFJ",
  "ENTP",
  "ENFP",
  "ENTJ",
  "ENFJ",
]);
export const scheduleEventSchema = obj({
  kind: eventKindSchema,
  date: z.string(),
  subject: z.string().optional(),
});

export const gradeLevelSchema = z.enum(["L1", "L2", "L3", "L4", "L5"]);
export const areaStateSchema = z.enum(["TOP", "MID", "LOW", "WEAK"]);
export const studentTypeSchema = z.literal([1, 2, 3, 4, 5, 6, 7, 8, 9]);
export const goalCellSchema = z.enum([
  "C_IN",
  "C_MIX",
  "C_EX",
  "C_NA",
  "E_IN",
  "E_MIX",
  "E_EX",
  "E_NA",
]);
export const subjectVerdictSchema = z.enum([
  "PRIORITY",
  "CHECK",
  "STRENGTH",
  "KEEP",
]);
export const admissionBandSchema = z.literal([1, 2, 3, 4]);
export const tempRuleAreaSchema = z.enum([
  "HS",
  "AD_RATIO",
  "AD_HOLISTIC",
  "PACE",
  "SUBJ",
]);
export const leverCodeSchema = z.enum([
  "LEVER_P1_LOG",
  "LEVER_P1_PLAN",
  "LEVER_P1_GOAL",
  "LEVER_H12_DEEP",
  "LEVER_H12_REC",
]);
const weekSchema = z.literal([1, 2, 3, 4]);
const scopeSchema = z.enum(["ALL", "M3", "NSU", "G3LATE"]);
const levelHmlSchema = z.enum(["H", "M", "L"]);

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

export const areaScoreSchema = obj({
  score: z.number(),
  state: areaStateSchema,
  level: gradeLevelSchema,
  gapToTarget: z.number(),
  checks: z.number(),
  minItem: z.number(),
});

export const serviceFitSchema = obj({
  code: serviceCodeSchema,
  fit: z.number(),
  difficulty: z.number(),
  hope: z.number(),
  deficit: z.number(),
  relatedMean: z.number(),
  band: z.enum(["S1", "S2", "S3"]),
});

export const planTaskSchema = obj({
  date: z.string(),
  day: z.number(),
  week: weekSchema,
  taskId: z.string(),
  doneId: z.string().optional(),
  column: z.literal([1, 2, 3]).optional(),
  area: areaCodeSchema.optional(),
  event: scheduleEventSchema.optional(),
});

const prescriptionItemShape = {
  question: z.enum(["q9", "q11"]),
  no: z.number(),
  area: areaCodeSchema,
  answer: likertSchema,
};
export const prescriptionItemSchema = obj(prescriptionItemShape);

export const prescriptionSchema = obj({
  lever: leverCodeSchema.nullable(),
  weak: list(
    obj({
      ...prescriptionItemShape,
      target: likertSchema,
      link: z.union([
        obj({ kind: z.literal("task"), task: planTaskSchema }),
        obj({ kind: z.literal("act"), actId: z.string() }),
      ]),
    }),
  ),
  strong: list(prescriptionItemSchema),
});

const p1AreasSchema = z.record(p1CodeSchema, areaScoreSchema).readonly();
const mindAreasSchema = z.record(mindCodeSchema, areaScoreSchema).readonly();
const p2AreasSchema = z.partialRecord(p2CodeSchema, areaScoreSchema).readonly();

export const diagnosisV3ScoresSchema = obj({
  track: trackCodeSchema,
  grade: z.number(),
  page1: obj({
    areas: p1AreasSchema,
    total: z.number(),
    level: gradeLevelSchema,
    order: list(p1CodeSchema),
  }),
  mind: obj({
    areas: mindAreasSchema,
    lowest: mindCodeSchema,
    highest: mindCodeSchema,
  }),
  page2: obj({
    areas: p2AreasSchema,
    total: z.number(),
    level: gradeLevelSchema,
    order: list(p2CodeSchema),
  }),
  reliability: obj({
    flags: z
      .record(z.enum(["F1", "F2", "F3", "F4", "F5", "F6"]), z.boolean())
      .readonly(),
    diagnosis: z.enum(["SIMPLE", "MID", "GOOD"]),
    temperament: z.enum(["CAUTION", "NORMAL"]),
  }),
  studentType: studentTypeSchema.nullable(),
  goal: obj({
    cell: goalCellSchema,
    ladder: obj({ far: z.boolean(), mid: z.boolean(), near: z.boolean() }),
  }),
  examOps: z.enum(["RISK", "MID", "OK"]),
  subjects: z
    .partialRecord(middleSubjectCodeSchema, subjectVerdictSchema)
    .readonly()
    .nullable(),
  temperament: obj({
    dims: z
      .record(tempDimSchema, obj({ score: z.number(), level: levelHmlSchema }))
      .readonly(),
    factors: z.record(tempFactorSchema, z.number()).readonly(),
    representative: z.union([
      obj({ kind: z.literal("single"), dim: tempDimSchema }),
      obj({ kind: z.literal("mixed"), dims: pair(tempDimSchema) }),
    ]),
    swayCause: z.enum(["NS", "SD", "RD"]),
    xchkHa: z.boolean(),
    xchkSust: z.boolean(),
    counsel: z.boolean(),
    rules: z.partialRecord(tempRuleAreaSchema, list(z.string())).readonly(),
    methods: list(z.enum(["M_NS", "M_HA", "M_PS"])),
  }),
  mbti: obj({
    type: mbtiTypeSchema,
    sampleN: z.number(),
    sharePct: z.number(),
    topFactors: list(z.number()),
    smallSample: z.boolean(),
  }).nullable(),
  admission: z.union([
    obj({ status: z.literal("HIDDEN") }),
    obj({ status: z.literal("SKIPPED") }),
    obj({ status: z.literal("NODATA") }),
    obj({
      status: z.literal("COMPUTED"),
      mode: z.enum(["PRECISE", "BASIC"]),
      grade9: z.number(),
      baseBand: admissionBandSchema,
      probability: z.number(),
      probabilityLow: z.number(),
      probabilityHigh: z.number(),
      band: admissionBandSchema,
    }),
  ]),
  services: obj({
    scope: scopeSchema,
    ranked: z.union([
      z.tuple([serviceFitSchema]).readonly(),
      pair(serviceFitSchema),
    ]),
    counselPinned: z.boolean(),
  }),
  urgency: obj({
    base: z.number(),
    lowAreas: z.number(),
    points: z.number(),
    level: z.enum(["L1", "L2", "L3", "L4"]),
  }),
  plan: obj({
    columns: z.tuple([p1CodeSchema, p1CodeSchema, p2CodeSchema]).readonly(),
    tasks: list(planTaskSchema),
    reducedWeeks: list(weekSchema),
    afterEvents: list(scheduleEventSchema),
    minLoad: z.number(),
    redxDate: z.string(),
  }),
  prescriptions: obj({
    page1: prescriptionSchema,
    page2: prescriptionSchema,
  }),
});

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

export const scoreBarSchema = obj({
  code: areaCodeSchema,
  label: z.string(),
  score: z.number(),
  state: z.string(),
  stateCode: areaStateSchema,
});

const stageSchema = obj({
  code: areaCodeSchema,
  label: z.string(),
  score: z.number(),
  state: z.string(),
  stateCode: areaStateSchema,
  broken: z.boolean(),
});

export const textBlockSchema = obj({ heading: z.string(), body: z.string() });

export const prescriptionTableSchema = obj({
  intro: z.string(),
  lever: z.string().optional(),
  weak: z.union([
    obj({
      kind: z.literal("items"),
      items: list(
        obj({
          question: z.string(),
          target: z.string(),
          link: z.string(),
        }),
      ),
    }),
    obj({ kind: z.literal("none"), text: z.string() }),
  ]),
  strong: list(obj({ question: z.string(), answer: z.string() })),
});

export const coverPageSchema = obj({
  studentName: z.string().optional(),
  gradeLabel: z.string(),
  schoolTypeLabel: z.string(),
  diagnosedAt: z.string(),
  toc: list(obj({ page: z.number(), title: z.string() })),
  headline: z.string(),
  stages: list(stageSchema),
  basis: z.string(),
});

export const page1Schema = obj({
  title: z.string(),
  typeSummary: obj({ name: z.string(), body: z.string() }).optional(),
  lead: z.string(),
  profile: obj({
    grade: z.string(),
    school: z.string(),
    target: z.string(),
    gpa: z.string(),
    trend: z.string(),
    period: obj({ from: z.string(), to: z.string(), redx: z.string() }),
    temperament: z.string(),
    reliability: z.string(),
  }),
  radar: obj({
    stages: list(scoreBarSchema),
    total: z.number(),
    target: z.number(),
  }),
  kpi1: obj({ label: z.string(), area: scoreBarSchema, subtitle: z.string() }),
  kpi2: obj({ label: z.string(), total: z.number(), sub: z.string() }),
  kpi3: obj({ label: z.string(), area: scoreBarSchema, sub: z.string() }),
  traitIntro: z.string(),
  traits: z
    .tuple([textBlockSchema, textBlockSchema, textBlockSchema])
    .readonly(),
  one: obj({ title: z.string(), actions: list(z.string()) }),
});

const ladderRungSchema = obj({ source: z.string(), text: z.string() });
const ladderAnswerRungSchema = obj({
  source: z.string(),
  text: z.string(),
  answer: z.string(),
});

export const page2Schema = obj({
  title: z.string(),
  lead: z.string(),
  specificity: obj({
    options: list(z.string()),
    selectedIndex: z.number(),
    university: z.string().optional(),
    major: z.string().optional(),
  }),
  reasons: obj({
    chips: list(z.string()),
    intrinsic: z.number(),
    extrinsic: z.number(),
  }).optional(),
  matrix: obj({
    cells: list(
      obj({ cell: goalCellSchema, name: z.string(), desc: z.string() }),
    ),
    highlighted: goalCellSchema.optional(),
    note: obj({ name: z.string(), desc: z.string() }).optional(),
  }),
  ladder: obj({
    far: z.boolean(),
    mid: z.boolean(),
    near: z.boolean(),
    text: z.string(),
    rungs: obj({
      far: ladderRungSchema,
      mid: ladderAnswerRungSchema,
      near: ladderAnswerRungSchema,
    }).optional(),
  }),
  tips: pair(z.string()),
});

export const page3Schema = obj({
  title: z.string(),
  lead: z.string(),
  gpa: z.string(),
  recent: z.string(),
  trend: z.string(),
  bars: obj({
    school: list(obj({ subject: middleSubjectCodeSchema, grade: z.number() })),
    mock: obj({
      month: z.number(),
      grades: list(obj({ subject: mockSubjectCodeSchema, grade: z.number() })),
    }).optional(),
  }).optional(),
  subjects: z.union([
    obj({
      kind: z.literal("table"),
      rows: list(
        obj({
          subject: middleSubjectCodeSchema,
          verdict: subjectVerdictSchema,
          text: z.string(),
        }),
      ),
      note: z.string(),
      excludedNote: z.string().optional(),
    }),
    obj({ kind: z.literal("skip"), note: z.string() }),
  ]),
  examOps: textBlockSchema,
  examOpsVerdict: z.string().optional(),
  examOpsEvidence: obj({
    item: z.string(),
    answer: z.string(),
    examRoom: z.string().optional(),
  }),
});

export const page4Schema = obj({
  title: z.string(),
  lead: z.string(),
  scoreNote: z.string(),
  cycle: obj({
    stages: list(stageSchema),
    total: z.number(),
    gradeText: z.string(),
    caption: z.string(),
  }),
  breaks: list(textBlockSchema),
  why: textBlockSchema.optional(),
  rx: prescriptionTableSchema,
});

export const page5Schema = obj({
  title: z.string(),
  lead: z.string(),
  groups: list(
    obj({
      area: z.string(),
      options: list(obj({ label: z.string(), selected: z.boolean() })),
    }),
  ),
  mind: obj({ bars: list(scoreBarSchema), note: z.string() }),
  interpretation: obj({ areas: list(z.string()), weak: z.string() }),
  crossCheck: z
    .union([
      obj({
        kind: z.literal("items"),
        items: list(
          obj({
            option: z.string(),
            area: scoreBarSchema,
            answers: list(obj({ question: z.string(), answer: z.string() })),
            text: z.string(),
          }),
        ),
      }),
      obj({ kind: z.literal("skipped"), text: z.string() }),
    ])
    .optional(),
});

export const page6Schema = obj({
  title: z.string(),
  lead: z.string(),
  bars: obj({
    areas: list(scoreBarSchema),
    total: z.number(),
    gradeText: z.string(),
  }),
  hardest: list(obj({ option: z.string(), area: z.string() })).optional(),
  overlap: z.string(),
  strengths: list(textBlockSchema),
  strengthNote: z.string().optional(),
  weaknesses: list(textBlockSchema),
  rx: prescriptionTableSchema,
});

const cutValueSchema = obj({ label: z.string(), value: z.number() });

export const page7Schema = obj({
  title: z.string(),
  lead: z.string(),
  result: z.union([
    obj({
      kind: z.literal("computed"),
      comparison: obj({
        cut50: cutValueSchema.optional(),
        cut70: cutValueSchema,
        mine: cutValueSchema,
        diff: z.string(),
        diff50: z.string().optional(),
        source: z.string(),
      }),
      band: obj({
        headline: z.string(),
        text: z.string(),
        precision: z.string().optional(),
      }),
    }),
    obj({
      kind: z.literal("notice"),
      text: z.string(),
      universityName: z.string().optional(),
      unitName: z.string().optional(),
    }),
  ]),
  cards: list(
    obj({
      question: z.string(),
      answer: z.string(),
      text: z.string().optional(),
    }),
  ).optional(),
  roadmap: obj({
    title: z.string(),
    steps: list(obj({ when: z.string(), text: z.string() })),
  }),
  notes: pair(z.string()),
});

export const page8Schema = obj({
  mbti: z.union([
    obj({
      kind: z.literal("type"),
      card: obj({
        type: mbtiTypeSchema,
        nick: z.string(),
        style: z.string(),
        share: z.string(),
      }),
      poles: list(
        obj({
          letter: z.string(),
          name: z.string(),
          habit: z.string(),
          tip: z.string(),
        }),
      ),
      factors: obj({
        lead: z.string(),
        names: list(z.string()),
        habits: list(z.string()),
        smallSample: z.string().optional(),
      }),
      links: list(z.string()),
    }),
    obj({
      kind: z.literal("none"),
      text: z.string(),
      habits: list(z.string()),
    }),
  ]),
  disclaimer: z.string(),
});

export const page9Schema = obj({
  title: z.string(),
  lead: z.string(),
  scaleNote: z.string(),
  hero: obj({ name: z.string(), sub: z.string(), body: z.string() }),
  dims: list(
    obj({
      dim: tempDimSchema,
      label: z.string(),
      score: z.number(),
      level: levelHmlSchema,
      levelLabel: z.string(),
      text: z.string(),
    }),
  ),
  study: obj({ strengths: list(z.string()), cautions: list(z.string()) }),
  crossCheck: list(z.string()),
  factors: obj({
    items: list(
      obj({
        factor: tempFactorSchema,
        heading: z.string(),
        text: z.string(),
      }),
    ),
    swayCause: z.string(),
  }),
  lowReliability: z.string().optional(),
  protect: z.string(),
});

export const page10Schema = obj({
  title: z.string(),
  intro: z.string(),
  admission: z.union([
    obj({
      kind: z.literal("rules"),
      areas: list(
        obj({
          area: tempRuleAreaSchema,
          name: z.string(),
          basis: list(obj({ label: z.string(), score: z.number() })),
          texts: list(z.string()),
        }),
      ),
    }),
    obj({ kind: z.literal("hidden"), text: z.string() }),
  ]),
  methods: list(z.string()),
});

export const page11Schema = obj({
  title: z.string(),
  lead: z.string(),
  urgency: obj({
    title: z.string().optional(),
    points: z.number().optional(),
    label: z.string(),
    text: z.string(),
  }),
  events: z.union([
    obj({
      kind: z.literal("events"),
      within: list(z.string()),
      after: z.string().optional(),
    }),
    obj({ kind: z.literal("none"), text: z.string() }),
  ]),
  table: obj({
    columns: z.tuple([z.string(), z.string(), z.string()]).readonly(),
    weeks: list(
      obj({
        week: weekSchema,
        cells: z.tuple([z.string(), z.string(), z.string()]).readonly(),
        reduced: z.boolean(),
      }),
    ),
    reduceNote: z.string().optional(),
    ruleNote: z.string(),
  }),
  numbers: obj({
    logMinutes: z.number(),
    rates: list(z.number()),
    minLoad: z.string(),
    weekend: z.string().optional(),
  }),
  styleTips: list(z.string()).optional(),
  checkpoints: list(z.string()),
});

export const plannerPageSchema = obj({
  week: weekSchema,
  goal: z.string(),
  badge: z.string(),
  redx: z.string(),
  done: list(z.string()),
  tasks: list(
    obj({
      area: z.string(),
      task: z.string(),
      due: z.string(),
      done: z.string().optional(),
    }),
  ),
  days: list(
    obj({
      date: z.string(),
      tasks: list(z.string()),
      highlight: z.boolean(),
    }),
  ),
  slip: list(z.string()),
});

export const serviceCardSchema = obj({
  code: serviceCodeSchema,
  name: z.string(),
  prefix: z.string(),
  text: z.string(),
  tags: list(z.string()),
});

export const page16Schema = obj({
  title: z.string(),
  lead: z.string(),
  preferences: list(z.string()),
  services: z.union([
    z.tuple([serviceCardSchema]).readonly(),
    pair(serviceCardSchema),
  ]),
  scopeNote: z.string().optional(),
  scope: scopeSchema.optional(),
  agenda: z.tuple([z.string(), z.string(), z.string()]).readonly(),
  reading: list(z.string()),
  footer: pair(z.string()),
});

export const diagnosisV3PagesSchema = obj({
  cover: coverPageSchema,
  p1: page1Schema,
  p2: page2Schema,
  p3: page3Schema,
  p4: page4Schema,
  p5: page5Schema,
  p6: page6Schema,
  p7: page7Schema.optional(),
  p8: page8Schema,
  p9: page9Schema,
  p10: page10Schema,
  p11: page11Schema,
  p12: plannerPageSchema,
  p13: plannerPageSchema,
  p14: plannerPageSchema,
  p15: plannerPageSchema,
  p16: page16Schema,
});

export const diagnosisV3DocumentSchema = obj({
  version: z.literal(SCHEMA_VERSION),
  scores: diagnosisV3ScoresSchema,
  pages: diagnosisV3PagesSchema,
});
