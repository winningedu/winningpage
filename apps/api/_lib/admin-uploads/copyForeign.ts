// 두 사이트는 같은 코드를 다른 Supabase 프로젝트로 돌린다. 한쪽 편집기에서 복사해 붙인 글은 상대
// 프로젝트의 이미지 URL 을 들고 오고, 상대가 파일을 정리하면 깨진다. 저장 전에 그 이미지를 이 사이트
// banners 로 복사하고 URL 을 바꾼다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  extensionOf,
  IMAGE_MIME_BY_EXT,
  isSafePath,
  PUBLIC_BUCKET,
} from "#api/_lib/admin-uploads/tmp.js";
import {
  collectMatches,
  replaceMatches,
} from "#api/_lib/admin-uploads/walkValues.js";
import { outboundFetch } from "#api/_lib/outbound.js";
import type { UploadField } from "#api/_lib/types.js";

// 첫 그룹은 호스트, 둘째는 경로다. 끊는 글자는 임시 URL 규칙과 같고, 쿼리도 통째로 잡는다.
const FOREIGN_URL =
  /https:\/\/([a-z0-9]{20}\.supabase\.co)\/storage\/v1\/object\/public\/banners\/([^\s"'<>()[\],?#]+)(?:\?[^\s"'<>()[\],#]*)?/g;

const withoutQuery = (url: string) => url.split("?")[0] as string;

function isImagePath(path: string) {
  const ext = extensionOf(path);
  return isSafePath(path) && ext !== null && ext in IMAGE_MIME_BY_EXT;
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
  const urls = new Map<string, string>();
  for (const [whole, host, path = ""] of matches) {
    if (host === ownHost || !isImagePath(path)) continue;
    const url = withoutQuery(whole);
    if (urls.has(url)) continue;
    const slash = path.lastIndexOf("/");
    const folder = path.slice(0, slash);
    const fields = Object.values(uploads);
    const field =
      fields.find((f) => f.folder === folder) ??
      fields.find((f) => f.kind === "image");
    if (!field) continue;
    const response = await outboundFetch(url, {
      direct: true,
      redirect: "error",
    });
    const dest = `${field.folder}/${path.slice(slash + 1)}`;
    await bucket.upload(dest, Buffer.from(await response.arrayBuffer()), {
      contentType: response.headers.get("content-type") ?? "",
      upsert: false,
    });
    urls.set(url, bucket.getPublicUrl(dest).data.publicUrl);
  }
  return replaceMatches(
    payload,
    FOREIGN_URL,
    (whole) => urls.get(withoutQuery(whole)) ?? whole,
  ) as T;
}
