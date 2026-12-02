// 카카오 로그인 쿠키 세 가지의 봉인(AES-256-GCM)과 속성.

import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  clearKakaoCookie,
  open,
  readKakaoCookie,
  seal,
  setKakaoCookie,
} from "./cookie.js";

const NOW = Date.UTC(2026, 11, 2, 0, 0, 0);
const PENDING = {
  mode: "signup" as const,
  kakaoId: 4012345678,
  email: "kid@example.com",
  name: "김하늘",
  phone: "01012345678",
  birthDate: "2009-11-24",
  gender: "female" as const,
};

beforeEach(() => {
  vi.stubEnv("KAKAO_SIGNING_SECRET", "x".repeat(44));
  vi.stubEnv("PUBLIC_SITE_URL", "https://www.winning.example");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("seal, open", () => {
  test("봉인한 값은 같은 종류로 열린다", () => {
    expect(open("pending", seal("pending", PENDING, NOW), NOW)).toEqual(
      PENDING,
    );
  });

  test("봉인한 값에 원문(이메일, 이름)이 보이지 않는다", () => {
    const sealed = seal("pending", PENDING, NOW);
    const decoded = Buffer.from(sealed, "base64url").toString("latin1");
    expect(decoded).not.toContain("kid@example.com");
    expect(sealed).not.toContain("kid");
  });

  test("다른 종류로는 열리지 않는다", () => {
    const sealed = seal(
      "state",
      { nonce: "n", intent: "login", userId: null },
      NOW,
    );
    expect(open("pending", sealed, NOW)).toBeNull();
    expect(open("session", sealed, NOW)).toBeNull();
  });

  test.each([
    ["state", 600],
    ["pending", 1800],
    ["session", 60],
  ] as const)("%s 는 %i 초 뒤 만료된다", (kind, seconds) => {
    const sealed = seal(kind, { a: 1 }, NOW);
    expect(open(kind, sealed, NOW + (seconds - 1) * 1000)).toEqual({ a: 1 });
    expect(open(kind, sealed, NOW + seconds * 1000)).toBeNull();
  });

  test("한 글자라도 바뀌면 열리지 않는다", () => {
    const raw = Buffer.from(seal("pending", PENDING, NOW), "base64url");
    raw[raw.length - 1] = (raw[raw.length - 1] ?? 0) ^ 1;
    expect(open("pending", raw.toString("base64url"), NOW)).toBeNull();
    expect(open("pending", "garbage", NOW)).toBeNull();
    expect(open("pending", "", NOW)).toBeNull();
  });

  test("다른 비밀값으로 봉인한 값은 열리지 않는다", () => {
    const sealed = seal("pending", PENDING, NOW);
    vi.stubEnv("KAKAO_SIGNING_SECRET", "y".repeat(44));
    expect(open("pending", sealed, NOW)).toBeNull();
  });

  test("다른 사이트(origin)에서 봉인한 값은 열리지 않는다", () => {
    const sealed = seal("pending", PENDING, NOW);
    vi.stubEnv("PUBLIC_SITE_URL", "https://schoolmentor.example");
    expect(open("pending", sealed, NOW)).toBeNull();
    vi.stubEnv("PUBLIC_SITE_URL", "https://www.winning.example/login");
    expect(open("pending", sealed, NOW)).toEqual(PENDING);
  });

  test("사이트 주소가 없으면 500 으로 던진다(사이트 없이 봉인하지 않는다)", () => {
    vi.stubEnv("PUBLIC_SITE_URL", "");
    vi.stubEnv("VITE_SITE_URL", "");
    expect(() => seal("pending", PENDING, NOW)).toThrow();
  });

  test("같은 값도 봉인할 때마다 다르다(무작위 IV)", () => {
    expect(seal("pending", PENDING, NOW)).not.toBe(
      seal("pending", PENDING, NOW),
    );
  });

  test("비밀값이 없으면 500 으로 던진다(기본값으로 봉인하지 않는다)", () => {
    vi.stubEnv("KAKAO_SIGNING_SECRET", "");
    expect(() => seal("pending", PENDING, NOW)).toThrow();
  });
});

describe("쿠키 속성", () => {
  const app = new Hono()
    .get("/set/:kind", (c) => {
      const kind = c.req.param("kind");
      if (kind === "state") {
        setKakaoCookie(c, "state", {
          nonce: "n",
          intent: "link",
          userId: "u1",
        });
      } else if (kind === "pending") {
        setKakaoCookie(c, "pending", PENDING);
      } else {
        setKakaoCookie(c, "session", {
          access_token: "at",
          refresh_token: "rt",
          expires_at: 1,
        });
      }
      return c.body(null, 204);
    })
    .get("/read", (c) => c.json({ pending: readKakaoCookie(c, "pending") }))
    .get("/clear", (c) => {
      clearKakaoCookie(c, "pending");
      return c.body(null, 204);
    });

  test.each([
    ["state", "__Host-kakao_state", null],
    ["pending", "__Host-kakao_pending", null],
    ["session", "__Host-kakao_session", 60],
  ])(
    "%s 는 __Host- 이름, HttpOnly, Secure, SameSite=Lax, Path=/, Max-Age=%s(null 은 브라우저 세션 쿠키)",
    async (kind, name, maxAge) => {
      const res = await app.request(`/set/${kind}`);
      const cookie = res.headers.get("set-cookie") ?? "";
      expect(cookie.startsWith(`${name}=`)).toBe(true);
      if (maxAge === null) {
        expect(cookie).not.toContain("Max-Age");
        expect(cookie).not.toContain("Expires");
      } else {
        expect(cookie).toContain(`Max-Age=${maxAge}`);
      }
      expect(cookie.split("; ")).toContain("Path=/");
      expect(cookie).not.toContain("Domain");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("Secure");
      expect(cookie).toContain("SameSite=Lax");
    },
  );

  test("요청 쿠키를 열어 스키마에 맞으면 값을, 아니면 null 을 준다", async () => {
    const good = seal("pending", PENDING);
    const bad = seal("pending", { mode: "signup" });
    const read = async (value: string) =>
      (await (
        await app.request("/read", {
          headers: { cookie: `__Host-kakao_pending=${value}` },
        })
      ).json()) as { pending: unknown };
    expect((await read(good)).pending).toEqual(PENDING);
    expect((await read(bad)).pending).toBeNull();
    expect((await (await app.request("/read")).json()) as unknown).toEqual({
      pending: null,
    });
  });

  test("지우기는 같은 경로로 Max-Age=0 을 보낸다", async () => {
    const res = await app.request("/clear");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("__Host-kakao_pending=;");
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("Path=/");
  });
});
