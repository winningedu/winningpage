// 프리미엄 자료 버킷(premium-materials)의 data SQL 과 로컬 버킷이 공용 상수와 같은지 대조한다.
import fs from "node:fs";
import {
  PREMIUM_FILE_RULES,
  PREMIUM_MATERIALS_BUCKET,
  PREMIUM_MIME_BY_EXT,
} from "@winning/shared/premium/materials.js";
import { describe, expect, test } from "vitest";

const mimeTypes = [...new Set(Object.values(PREMIUM_MIME_BY_EXT))];
const maxBytes = Math.max(
  ...Object.values(PREMIUM_FILE_RULES).map((rule) => rule.maxBytes),
);

describe("premium-materials 버킷", () => {
  test("data SQL 은 비공개, 50MB, 허용 형식만의 멱등 문 하나이고 정책이 없다", () => {
    const name = fs
      .readdirSync("supabase/data")
      .find((file) => file.endsWith("_premium_materials_bucket.sql"));
    if (!name) throw new Error("premium-materials 버킷 data SQL 이 없다");
    const statements = fs
      .readFileSync(`supabase/data/${name}`, "utf8")
      .replace(/--.*$/gm, "")
      .replace(/\s+/g, " ")
      .trim();

    expect(maxBytes).toBe(50 * 1024 * 1024);
    expect(statements).toBe(
      `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('${PREMIUM_MATERIALS_BUCKET}', '${PREMIUM_MATERIALS_BUCKET}', false, ${maxBytes}, array[ ${mimeTypes.map((mime) => `'${mime}'`).join(", ")} ]) on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;`,
    );
  });

  test("로컬 버킷(config.toml)도 같은 값이다", () => {
    const toml = fs.readFileSync("supabase/config.toml", "utf8");
    expect(toml).toContain(
      `[storage.buckets.${PREMIUM_MATERIALS_BUCKET}]\npublic = false\nfile_size_limit = "50MiB"\nallowed_mime_types = ${JSON.stringify(mimeTypes).replaceAll(",", ", ")}\n`,
    );
  });
});
