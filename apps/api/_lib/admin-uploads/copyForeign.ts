// 두 사이트는 같은 코드를 다른 Supabase 프로젝트로 돌린다. 한쪽 편집기에서 복사해 붙인 글은 상대
// 프로젝트의 이미지 URL 을 들고 오고, 상대가 파일을 정리하면 깨진다. 저장 전에 그 이미지를 이 사이트
// banners 로 복사하고 URL 을 바꾼다.

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mapBounded } from "@winning/core/concurrency/mapBounded.js";
import { UPLOAD_ERROR } from "@winning/shared/uploads/preview.js";
import {
  extensionOf,
  IMAGE_MIME_BY_EXT,
  isSafePath,
  MAX_UPLOAD_BYTES,
  PUBLIC_BUCKET,
  STORAGE_PARALLEL,
  validateUpload,
} from "#api/_lib/admin-uploads/tmp.js";
import {
  collectMatches,
  replaceMatches,
} from "#api/_lib/admin-uploads/walkValues.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { RouteParamError } from "#api/_lib/hono/routeParam.js";
import { outboundFetch } from "#api/_lib/outbound.js";
import type { UploadField } from "#api/_lib/types.js";

interface ForeignImage {
  url: string;
  field: UploadField;
  ext: string;
}

// 첫 그룹은 호스트, 둘째는 경로다. 끊는 글자는 임시 URL 규칙과 같고, 쿼리도 통째로 잡는다.
// 경로에는 슬래시가 들어가므로 붙어 있는 다음 URL 앞에서 끊고, 문자열에 담긴 JSON 의 \" 앞에서도 끊는다.
const FOREIGN_URL =
  /https:\/\/([a-z0-9]{20}\.supabase\.co)\/storage\/v1\/object\/public\/banners\/((?:(?!https?:\/\/)[^\s"'<>()[\],?#\\])+)(?:\?(?:(?!https?:\/\/)[^\s"'<>()[\],#\\])*)?/g;

const withoutQuery = (url: string) => url.split("?")[0] as string;

/** 복사할 수 있는 경로면 확장자, 아니면 null. */
function imageExtension(path: string) {
  const ext = extensionOf(path);
  return isSafePath(path) && ext !== null && ext in IMAGE_MIME_BY_EXT
    ? ext
    : null;
}

const unavailable = () =>
  new ProblemError(
    503,
    "다른 사이트의 이미지를 가져오지 못했어요. 잠시 뒤 다시 저장해 주세요.",
    UPLOAD_ERROR.UPLOAD_FOREIGN_UNAVAILABLE,
  );

/** 본문을 limit 바이트를 넘는 순간까지만 읽는다. content-length 는 없거나 틀릴 수 있다. */
async function readUpTo(body: AsyncIterable<Uint8Array> | null, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.length;
    // 루프를 빠져나가면 스트림이 취소된다.
    if (size > limit) break;
    chunks.push(chunk);
  }
  return { size, chunks };
}

/** 원본이 이미 없으면(400, 404) null. Supabase 는 없는 공개 객체에 400 을 준다. */
async function download({ url, field, ext }: ForeignImage) {
  const response = await outboundFetch(url, {
    direct: true,
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 400 || response.status === 404) return null;
    throw new Error(`status ${response.status}`);
  }
  const contentType = (response.headers.get("content-type") ?? "")
    .replace(/;.*/, "")
    .trim()
    .toLowerCase();
  const check = (size: number) => {
    const rejection = validateUpload(field, {
      fileName: `image.${ext}`,
      contentType,
      size,
    });
    if (rejection) throw new RouteParamError("values", rejection.message);
  };
  try {
    check(Number(response.headers.get("content-length") ?? 0));
  } catch (error) {
    await response.body?.cancel();
    throw error;
  }
  const { size, chunks } = await readUpTo(
    response.body,
    field.maxBytes ?? MAX_UPLOAD_BYTES,
  );
  check(size);
  return { contentType, body: Buffer.concat(chunks) };
}

// 검증 거절(400)이 아닌 실패는 모두 503 이다. 로그에는 쿼리를 뗀 원본 주소를 남긴다.
async function orUnavailable<T>(url: string, work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RouteParamError) throw error;
    console.error("foreign image copy failed:", url, error);
    throw unavailable();
  }
}

/** payload 안의 다른 프로젝트 이미지를 복사하고 URL 을 바꾼 새 payload 를 돌려준다. */
export async function copyForeignImages<T>(
  admin: SupabaseClient,
  uploads: Readonly<Record<string, UploadField>>,
  payload: T,
): Promise<T> {
  const matches = collectMatches(payload, FOREIGN_URL);
  if (matches.length === 0) return payload;
  const bucket = admin.storage.from(PUBLIC_BUCKET);
  const ownHost = new URL(bucket.getPublicUrl("").data.publicUrl).host;
  const fields = Object.values(uploads);
  const plan = new Map<string, ForeignImage>();
  for (const [whole, host, path = ""] of matches) {
    const ext = imageExtension(path);
    if (host === ownHost || ext === null) continue;
    const folder = path.slice(0, path.lastIndexOf("/"));
    const field =
      fields.find((f) => f.folder === folder) ??
      fields.find((f) => f.kind === "image");
    if (!field) continue;
    const url = withoutQuery(whole);
    plan.set(url, { url, field, ext });
  }

  // 모두 받아 확인한 뒤에 올린다. 한 장이라도 어긋나면 아무것도 복사하지 않는다.
  const downloaded = await mapBounded(
    [...plan.values()],
    STORAGE_PARALLEL,
    async (image) => {
      const file = await orUnavailable(image.url, () => download(image));
      return file && { ...image, ...file };
    },
  );
  const files = downloaded.filter((file) => file !== null);

  const urls = new Map<string, string>();
  await mapBounded(files, STORAGE_PARALLEL, (file) =>
    orUnavailable(file.url, async () => {
      // 원본 이름은 폴더와 사이트마다 겹치므로 사본은 늘 새 이름이다.
      const dest = `${file.field.folder}/${randomUUID()}.${file.ext}`;
      const { error } = await bucket.upload(dest, file.body, {
        contentType: file.contentType,
        upsert: false,
      });
      if (error) throw error;
      urls.set(file.url, bucket.getPublicUrl(dest).data.publicUrl);
    }),
  );
  return replaceMatches(
    payload,
    FOREIGN_URL,
    (whole) => urls.get(withoutQuery(whole)) ?? whole,
  ) as T;
}
