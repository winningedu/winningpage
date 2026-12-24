import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { versionJson } from "./vite.versionJson.mjs";

function build(env: Record<string, string>) {
  const plugin = versionJson();
  const emitFile = vi.fn();
  plugin.configResolved({ env });
  plugin.generateBundle.call({ emitFile });
  return emitFile;
}

describe("versionJson", () => {
  it("번들이 보는 배포 id 를 version.json 으로 내보낸다", () => {
    expect(build({ VITE_VERCEL_DEPLOYMENT_ID: "dpl_1" })).toHaveBeenCalledWith({
      type: "asset",
      fileName: "version.json",
      source: '{"id":"dpl_1"}',
    });
  });

  it.each([{}, { VITE_VERCEL_DEPLOYMENT_ID: "" }])(
    "배포 id 가 없으면 내보내지 않는다 (%j)",
    (env) => {
      expect(build(env)).not.toHaveBeenCalled();
    },
  );

  it("vite 설정에 붙어 있다", async () => {
    const config = (await import("./vite.config.js")).default;
    const names = (config.plugins ?? [])
      .flat()
      .map((plugin) => (plugin && "name" in plugin ? plugin.name : undefined));
    expect(names).toContain("version-json");
  });
});

describe("vercel.json 의 /version.json", () => {
  const vercel = JSON.parse(
    readFileSync(
      path.join(import.meta.dirname, "../..", "vercel.json"),
      "utf-8",
    ),
  );

  it("늘 재검증하게 한다", () => {
    expect(vercel.headers).toContainEqual({
      source: "/version.json",
      headers: [
        {
          key: "cache-control",
          value: "public, max-age=0, must-revalidate",
        },
      ],
    });
  });

  it("어떤 rewrite 에도 걸리지 않는다", () => {
    const matched = vercel.rewrites.filter(({ source }: { source: string }) =>
      new RegExp(`^${source.replace(/\/:\w+/g, "/[^/]+")}$`).test(
        "/version.json",
      ),
    );
    expect(matched).toEqual([]);
  });
});
