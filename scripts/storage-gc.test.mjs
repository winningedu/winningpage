import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const script = join(import.meta.dirname, "storage-gc.mjs");

// 유예기간 7일보다 확실히 오래된 시각
const OLD = "2020-01-01T00:00:00Z";

/** @type {string} */
let root;
/** @type {import("node:http").Server | undefined} */
let server;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "storage-gc-"));
});

afterEach(() => {
  server?.close();
  rmSync(root, { recursive: true, force: true });
});

/**
 * 가짜 Supabase 서버를 띄우고 --delete 로 스크립트를 실행한다.
 * @param {string[]} forbidden 조회가 403 인 테이블
 */
async function runDelete(forbidden) {
  /** @type {string[]} */
  const deleted = [];
  const column = { type: "string" };
  const definitions = {
    pages: { properties: { image_url: column } },
    orders: { properties: { memo: column } },
    ip_attempts: { properties: { scope: column, ip: column } },
    idempotency_keys: { properties: { request_hash: column } },
  };

  const fake = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1");
      /**
       * @param {unknown} value
       * @param {number} [status]
       */
      const send = (value, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (pathname === "/rest/v1/") return send({ definitions });
      if (pathname.startsWith("/rest/v1/")) {
        const table = pathname.slice("/rest/v1/".length);
        if (forbidden.includes(table)) return send({ code: "42501" }, 403);
        return send(
          table === "pages"
            ? [
                {
                  image_url:
                    "https://example.invalid/storage/v1/object/public/banners/used.png",
                },
              ]
            : [],
        );
      }
      if (pathname === "/storage/v1/object/list/banners")
        return send(
          ["used.png", "orphan.png"].map((name) => ({
            name,
            id: name,
            updated_at: OLD,
          })),
        );
      if (pathname.startsWith("/storage/v1/object/list/")) return send([]);
      if (req.method === "DELETE") {
        deleted.push(...JSON.parse(body).prefixes);
        return send([]);
      }
      return send({}, 404);
    });
  });
  server = fake;
  await new Promise((resolve) => fake.listen(0, "127.0.0.1", () => resolve(0)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (
    fake.address()
  );
  const envFile = join(root, "gc.env");
  writeFileSync(
    envFile,
    `SUPABASE_URL=http://127.0.0.1:${port}\nSUPABASE_SECRET_KEY=dummy\n`,
  );

  // 가짜 서버가 같은 프로세스에 있어 spawnSync 는 응답을 막는다.
  const child = spawn("node", [script, "--env", envFile, "--delete"]);
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  const status = await new Promise((resolve) => child.on("close", resolve));
  return { status, output, deleted };
}

describe("storage-gc --delete", () => {
  test("참조를 담지 않는 잠긴 두 테이블은 건너뛰고 오래된 미참조 파일만 지운다", async () => {
    const result = await runDelete(["ip_attempts", "idempotency_keys"]);

    expect(result.status, result.output).toBe(0);
    expect(result.deleted).toEqual(["orphan.png"]);
    expect(result.output).toContain("- ip_attempts 스캔 제외(NO_REF_TABLES)");
    expect(result.output).toContain(
      "- idempotency_keys 스캔 제외(NO_REF_TABLES)",
    );
  });

  test("목록에 없는 테이블이 403 이면 삭제를 거부한다", async () => {
    const result = await runDelete([
      "orders",
      "ip_attempts",
      "idempotency_keys",
    ]);

    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain("삭제 거부");
    expect(result.output).toContain("orders");
    expect(result.deleted).toEqual([]);
  });
});
