// 돈, 이용횟수, 쿠폰을 바꾸는 POST 의 Idempotency-Key(소유자 결정 B4). 서버 규칙은 api/_lib/hono/idempotency.ts.
// 사용자 행동 하나에 crypto.randomUUID() 하나를 쓴다. 끝나지 않은(실패한) 같은 요청을 다시 보내면 같은 키를 다시 싣고,
// 성공한 뒤(done)나 주소, 본문이 바뀌면 새 행동이라 새 키를 만든다. 요청 함수마다 하나씩 모듈에 둔다.

import { IDEMPOTENCY_KEY_HEADER } from "../../../shared/http/idempotency.js";

export function idempotencyKey() {
  let current: { request: string; key: string } | undefined;
  return {
    headers(path: string, body: unknown): Record<string, string> {
      const request = `${path} ${JSON.stringify(body)}`;
      if (current?.request !== request) {
        current = { request, key: crypto.randomUUID() };
      }
      return { [IDEMPOTENCY_KEY_HEADER]: current.key };
    },
    done() {
      current = undefined;
    },
  };
}
