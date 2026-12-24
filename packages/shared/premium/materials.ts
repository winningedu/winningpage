type Extension = keyof typeof PREMIUM_MIME_BY_EXT;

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
