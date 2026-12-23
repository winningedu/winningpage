// 돈, 이용횟수, 쿠폰을 바꾸는 POST 의 Idempotency-Key(소유자 결정 B4). 서버 규칙은 apps/api/_lib/hono/idempotency.ts.
// 사용자 행동 하나에 crypto.randomUUID() 하나를 쓴다. 끝나지 않은(실패한) 같은 요청을 다시 보내면 같은 키를 다시 싣고,
// 성공한 뒤(done)나 주소, 본문이 바뀌면 새 행동이라 새 키를 만든다. 요청 함수마다 하나씩 모듈에 둔다.
// 4xx 는 서버가 키를 풀고 5xx 는 서버가 저장하므로 실패에는 done() 을 부르지 않는다. 같은 요청의 재전송은 같은 키다.

import { IDEMPOTENCY_KEY_HEADER } from "@winning/shared/http/idempotency.js";

export function idempotencyKey() {
  let current: { request: string; key: string } | undefined;
  return {
    start(path: string, body: unknown) {
      const request = `${path} ${JSON.stringify(body)}`;
      if (current?.request !== request) {
        current = { request, key: crypto.randomUUID() };
      }
      const { key } = current;
      return {
        headers: { [IDEMPOTENCY_KEY_HEADER]: key },
        /** 이 요청이 성공했을 때 부른다. 그 사이 다른 요청이 키를 바꿨으면 그 키는 두고 간다. */
        done() {
          if (current?.key === key) current = undefined;
        },
      };
    },
  };
}
