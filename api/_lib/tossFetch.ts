// 토스페이먼츠 API 호출 공용 전송 계층.
//
// 토스는 IP 화이트리스트를 쓰지 않으므로 고정 IP 프록시 없이 직접 나가고(direct),
// 응답 대기만 끊는다. 재시도는 하지 않는다. 승인과 취소가 타임아웃으로 끊겨도
// 토스 쪽에서는 이미 처리됐을 수 있어서, 이후 판단은 각 라우트가 조회 API 와
// 멱등키로 한다.
//
// 60초: 토스 용어집 "타임아웃" 문서가 결제 처리 API 의 Read Timeout 을 60초로
// 설정하라고 안내한다(https://docs.tosspayments.com/resources/glossary/timeout).

import { outboundFetch } from "#api/_lib/outbound.js";

const TOSS_TIMEOUT_MS = 60_000;

export function tossFetch(
  url: string,
  init: Parameters<typeof outboundFetch>[1] = {},
) {
  return outboundFetch(url, {
    ...init,
    direct: true,
    timeoutMs: TOSS_TIMEOUT_MS,
  }) as unknown as Promise<Response>;
}
