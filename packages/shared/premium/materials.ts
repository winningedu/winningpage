// 자료 라우트(/api/admin/premium-materials, /api/console/materials, /api/premium/materials)의 API 계약.

import { z } from "zod";
import { keywordParam } from "#shared/common/keyword.js";
import {
  hasStudentRecordName,
  STUDENT_RECORD_NAME_MESSAGE,
} from "#shared/common/studentRecord.js";
import { PREMIUM_GUIDE_ITEM, PREMIUM_ITEMS } from "#shared/premium/items.js";

type Extension = keyof typeof PREMIUM_MIME_BY_EXT;

export type PremiumUploadUrl = z.output<typeof premiumUploadUrlSchema>;
export type PremiumMaterial = z.output<typeof premiumMaterialSchema>;
export type PremiumMaterialList = z.output<typeof premiumMaterialListSchema>;
export type PremiumDownload = z.output<typeof premiumDownloadSchema>;
export type PremiumAssignedStudentList = z.output<
  typeof premiumAssignedStudentListSchema
>;

export const premiumMaterialsQuery = z.object({ studentId: z.guid() });
export const premiumMaterialParams = z.object({ id: z.guid() });
/** 학생은 studentId 를 안 보낸다. 학부모만 자녀를 고른다. */
export const premiumViewedMaterialsQuery = premiumMaterialsQuery.partial();
export const premiumAssignedStudentsQuery = z.object({ q: keywordParam });

/** 올리기 완료가 DB 에서 거절될 때의 code. */
export const PREMIUM_MATERIAL_CODE = {
  REJECTED: "PREMIUM_MATERIAL_REJECTED",
} as const;

const kindSchema = z.enum(["안내문", "정기", "옵션"]);

// 제어 문자, 글자 방향을 바꾸는 문자, 경로 구분자는 내려받는 이름을 속일 수 있어 받지 않는다.
// 짝 없는 서로게이트(Cs)는 저장할 수 없다. macOS 의 풀어 쓴(NFD) 한글 이름은 NFC 로 맞춘다.
const fileNameSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(
    /^[^\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\p{Cs}/\\]*$/u,
    "파일 이름을 확인해 주세요.",
  )
  .normalize("NFC")
  .refine((name) => !hasStudentRecordName(name), STUDENT_RECORD_NAME_MESSAGE);

/** POST / 본문(올리기 완료). 안내문만 회차가 없고, 안내문 항목 값을, 리포트는 항목과 그 종류를 받는다. */
export const premiumMaterialCreateSchema = z
  .object({
    studentId: z.guid(),
    kind: kindSchema,
    item: z.enum([
      PREMIUM_GUIDE_ITEM,
      ...PREMIUM_ITEMS.map((entry) => entry.item),
    ]),
    roundId: z.guid().nullable(),
    fileName: fileNameSchema,
    tempName: z.string().max(255),
  })
  .refine((value) => (value.kind === "안내문") === (value.roundId === null), {
    path: ["roundId"],
    message: "회차를 확인해 주세요.",
  })
  .refine(
    ({ kind, item }) =>
      kind === "안내문"
        ? item === PREMIUM_GUIDE_ITEM
        : PREMIUM_ITEMS.some(
            (entry) => entry.item === item && entry.kind === kind,
          ),
    { path: ["kind"], message: "항목의 종류를 확인해 주세요." },
  );

/** 자료 한 건. 저장 경로와 주소는 싣지 않는다. */
export const premiumMaterialSchema = z.object({
  id: z.string(),
  kind: kindSchema,
  item: z.string(),
  roundId: z.string().nullable(),
  /** 안내문은 null. */
  round: z.number().nullable(),
  fileName: z.string(),
  sizeBytes: z.number(),
  format: z.string(),
  createdAt: z.string(),
});

export const premiumMaterialListSchema = z.object({
  items: z.array(premiumMaterialSchema),
});

/** 콘솔의 학생 선택 상자. 담당 학생만 온다. */
export const premiumAssignedStudentListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      grade: z.string().nullable(),
      className: z.string(),
      number: z.number().int().nullable(),
    }),
  ),
  total: z.number().int(),
});

/** 600초 뒤 만료되는 첨부 내려받기 주소. */
export const premiumDownloadSchema = z.object({ url: z.string() });

/** POST /upload-url 본문. 크기와 내용은 올린 뒤 완료 요청에서 실제 파일로 본다. */
export const premiumUploadUrlRequestSchema = z.object({
  fileName: fileNameSchema,
});

export const premiumUploadUrlSchema = z.object({
  /** 완료 요청에 그대로 돌려보낼 임시 객체 이름. */
  tempName: z.string(),
  uploadUrl: z.string(),
});

const MiB = 1024 * 1024;

/** 저장소에 올릴 때 쓰는 확장자별 Content-Type. 버킷의 허용 목록과 같아야 한다. */
export const PREMIUM_MIME_BY_EXT = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
  hwp: "application/x-hwp",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

const REPORT_EXTENSIONS: readonly Extension[] = [
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "pdf",
  "hwp",
  "doc",
];

const REPORT_RULE = { maxBytes: 50 * MiB, extensions: REPORT_EXTENSIONS };

/** 자료 종류(premium_materials.kind)별 크기와 확장자. 리포트 자료는 DOCX 를 받지 않는다. */
export const PREMIUM_FILE_RULES = {
  안내문: {
    maxBytes: 20 * MiB,
    extensions: [...REPORT_EXTENSIONS, "docx"] as readonly Extension[],
  },
  정기: REPORT_RULE,
  옵션: REPORT_RULE,
};

/** 프리미엄 안내문과 리포트를 두는 비공개 저장소 버킷. 객체 경로는 premium_materials.storage_path 그대로다. */
export const PREMIUM_MATERIALS_BUCKET = "premium-materials";
