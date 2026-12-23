// 카카오 로그인 쿠키 세 가지(state, 임시 보관, 세션 교환)를 AES-256-GCM 으로 봉인하고 연다.
// 봉인한 값에 종류(kind)와 만료(exp)를 넣어 한 종류를 다른 종류로 쓰지 못하게 한다. 키는 KAKAO_SIGNING_SECRET 에서 HKDF(info 에 사이트 origin)로 만든다.
// 카카오에서 받은 정보는 가입 제출 전까지 DB 가 아니라 이 쿠키에만 둔다(개인정보 보호법 제22조의2). 카카오 토큰은 어디에도 두지 않는다.

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import {
  kakaoIntentSchema,
  kakaoPendingResponseSchema,
  kakaoSessionSchema,
} from "@winning/shared/auth/kakao.js";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { signingSecret, siteOrigin } from "#api/_lib/auth/kakao/env.js";

type CookieKind = keyof typeof KAKAO_COOKIE;
type CookieValue<K extends CookieKind> = z.output<
  (typeof KAKAO_COOKIE)[K]["schema"]
>;

// __Host- 이름은 브라우저가 Secure, Path=/, Domain 없음일 때만 받는다(하위 도메인이 덮어쓰지 못한다).
const COOKIE_PATH = "/";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_INFO = "winningpage kakao cookie";

const envelopeSchema = z.object({
  kind: z.string(),
  exp: z.number(),
  payload: z.unknown(),
});

/**
 * 종류마다 쿠키 이름, 봉인 수명(ttl, 초), 값 스키마. state 와 pending 은 Max-Age 없는 브라우저 세션 쿠키이고
 * 수명은 봉인한 exp 가 정한다. 세션 교환 쿠키만 Max-Age(cookieMaxAge)를 둔다.
 */
const KAKAO_COOKIE = {
  /** start 가 만들고 callback 이 지운다. nonce 가 카카오 state 다. link 면 시작한 회원 id 가 있다. */
  state: {
    name: "__Host-kakao_state",
    ttl: 600,
    schema: z.object({
      nonce: z.string(),
      intent: kakaoIntentSchema,
      userId: z.string().nullable(),
    }),
  },
  /** 가입(signup) 또는 비밀번호 한 번 연결(link) 전의 카카오 정보. */
  pending: {
    name: "__Host-kakao_pending",
    ttl: 1800,
    schema: kakaoPendingResponseSchema.extend({ kakaoId: z.number().int() }),
  },
  /** 콜백이 발급한 Supabase 세션. POST /session 이 한 번 돌려주고 지운다. */
  session: {
    name: "__Host-kakao_session",
    ttl: 60,
    cookieMaxAge: 60,
    schema: kakaoSessionSchema,
  },
} as const;

/** 사이트 origin 을 info 에 넣어 한 사이트에서 봉인한 쿠키가 다른 사이트에서 열리지 않게 한다. */
function key(): Buffer {
  return Buffer.from(
    hkdfSync("sha256", signingSecret(), "", `${KEY_INFO} ${siteOrigin()}`, 32),
  );
}

/** iv(12) + tag(16) + 암호문을 base64url 로. */
export function seal(
  kind: CookieKind,
  payload: unknown,
  nowMs = Date.now(),
): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const exp = Math.floor(nowMs / 1000) + KAKAO_COOKIE[kind].ttl;
  const plain = JSON.stringify({ kind, exp, payload });
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** 같은 종류이고 만료 전이며 위변조가 없으면 봉인한 값, 아니면 null. */
export function open(
  kind: CookieKind,
  sealed: string,
  nowMs = Date.now(),
): unknown {
  const raw = Buffer.from(sealed, "base64url");
  if (raw.length <= IV_BYTES + TAG_BYTES) return null;
  const secretKey = key();
  let parsed: unknown;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      secretKey,
      raw.subarray(0, IV_BYTES),
    );
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const plain = Buffer.concat([
      decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]);
    parsed = JSON.parse(plain.toString("utf8"));
  } catch {
    return null;
  }
  const envelope = envelopeSchema.safeParse(parsed);
  if (!envelope.success) return null;
  const { kind: sealedKind, exp, payload } = envelope.data;
  if (sealedKind !== kind || exp <= Math.floor(nowMs / 1000)) return null;
  return payload;
}

export function setKakaoCookie<K extends CookieKind>(
  c: Context,
  kind: K,
  value: CookieValue<K>,
): void {
  const spec = KAKAO_COOKIE[kind];
  setCookie(c, spec.name, seal(kind, value), {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: COOKIE_PATH,
    ...("cookieMaxAge" in spec ? { maxAge: spec.cookieMaxAge } : {}),
  });
}

/** 요청의 쿠키를 연다. 없거나 열리지 않거나 스키마에 맞지 않으면 null. */
export function readKakaoCookie<K extends CookieKind>(
  c: Context,
  kind: K,
): CookieValue<K> | null {
  const spec = KAKAO_COOKIE[kind];
  const sealed = getCookie(c, spec.name);
  if (!sealed) return null;
  const parsed = (spec.schema as z.ZodType).safeParse(open(kind, sealed));
  // 스키마는 KAKAO_COOKIE[kind] 의 것이라 결과 타입이 CookieValue<K> 와 같다.
  return parsed.success ? (parsed.data as CookieValue<K>) : null;
}

export function clearKakaoCookie(c: Context, kind: CookieKind): void {
  deleteCookie(c, KAKAO_COOKIE[kind].name, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: COOKIE_PATH,
  });
}
