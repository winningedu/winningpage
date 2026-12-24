// 올린 자료 파일 확인. 확장자가 종류에 허용되고 내용이 그 확장자의 형식이어야 한다.

import {
  PREMIUM_FILE_RULES,
  type PREMIUM_MIME_BY_EXT,
} from "@winning/shared/premium/materials.js";
import { extensionOf } from "#api/_lib/admin-uploads/tmp.js";
import { compoundStreamHead } from "#api/_lib/premium/compoundFile.js";
import { isDocx } from "#api/_lib/premium/docxFile.js";

const hasAt = (file: Buffer, offset: number, signature: string | number[]) => {
  const expected = Buffer.from(signature as string);
  return file.subarray(offset, offset + expected.length).equals(expected);
};

const isJpeg = (file: Buffer) => hasAt(file, 0, [0xff, 0xd8, 0xff]);

const CONTENT: Partial<
  Record<keyof typeof PREMIUM_MIME_BY_EXT, (file: Buffer) => boolean>
> = {
  png: (file) =>
    hasAt(file, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpg: isJpeg,
  jpeg: isJpeg,
  gif: (file) => hasAt(file, 0, "GIF87a") || hasAt(file, 0, "GIF89a"),
  webp: (file) => hasAt(file, 0, "RIFF") && hasAt(file, 8, "WEBP"),
  pdf: (file) => hasAt(file, 0, "%PDF-"),
  // 둘 다 복합 파일이라 루트 스트림으로 가른다.
  hwp: (file) => {
    const head = compoundStreamHead(file, "FileHeader");
    return head !== null && hasAt(head, 0, "HWP Document File");
  },
  doc: (file) => compoundStreamHead(file, "WordDocument") !== null,
  docx: isDocx,
};

/** 문제가 없으면 null. 크기는 실제 파일로 잰다. */
export function checkMaterialFile(
  kind: keyof typeof PREMIUM_FILE_RULES,
  fileName: string,
  file: Buffer,
): "type" | "size" | null {
  const rule = PREMIUM_FILE_RULES[kind];
  const ext = rule.extensions.find(
    (allowed) => allowed === extensionOf(fileName),
  );
  if (!ext) return "type";
  if (file.length > rule.maxBytes) return "size";
  return CONTENT[ext]?.(file) ? null : "type";
}
