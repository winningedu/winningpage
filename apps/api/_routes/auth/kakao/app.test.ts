// 카카오 라우트가 루트 앱에 붙었는지 본다. 경로마다 모르는 메서드는 405 이고 Allow 가 메서드 목록이다.
// vercel.json rewrite 와 첫 미들웨어(인증) 검사는 apps/api/_routes/app.test.ts 가 라우트 표 전체로 한다.

import { describe, expect, test } from "vitest";
import { app } from "#api/_routes/app.js";

const ROUTES: [string, string][] = [
  ["/api/auth/kakao/callback", "GET"],
  ["/api/auth/kakao/link-login", "POST"],
  ["/api/auth/kakao/pending", "DELETE, GET, HEAD"],
  ["/api/auth/kakao/session", "POST"],
  ["/api/auth/kakao/signup", "POST"],
  ["/api/auth/kakao/start", "POST"],
  ["/api/auth/kakao/status", "GET, HEAD"],
  ["/api/auth/kakao/unlink", "POST"],
  ["/api/auth/kakao/unlink-webhook", "GET, POST"],
];

describe("카카오 라우트", () => {
  test.each(ROUTES)("%s 는 루트 앱에 있다(Allow: %s)", async (path, allow) => {
    const response = await app.request(path, { method: "OPTIONS" });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe(allow);
  });
});
