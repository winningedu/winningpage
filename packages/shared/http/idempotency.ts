// Idempotency-Key 헤더 계약. 돈, 이용횟수, 쿠폰을 바꾸는 POST 가 쓴다(소유자 결정 S3, B4).
// 브라우저는 사용자 행동 한 번에 crypto.randomUUID() 하나를 만들고 같은 행동을 다시 보낼 때 같은 값을 쓴다.
// 서버(apps/api/_lib/hono/idempotency.ts)는 같은 사용자, 라우트, 키의 2xx 응답을 24시간 저장해 돌려준다.

import { z } from "zod";

export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

export const idempotencyKeySchema = z.string().trim().min(1).max(255);
