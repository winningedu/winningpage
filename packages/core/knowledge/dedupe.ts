// 수행평가 지식 DB 중복 감지 순수 함수. 브라우저(엑셀 업로드 미리보기)와
// 서버(apps/api/_routes/admin/knowledge-dedupe.ts)가 이 파일 하나를 같이 import 해
// 정규화 규칙이 두 벌로 갈라지지 않게 한다. 그래서 node 전용 모듈을 쓰지 않는다.
// 한도, 필드 목록, 요청과 응답의 모양은 packages/shared/knowledge/contract.ts 가 정하고 여기서 다시 내보낸다.

import {
  type BulkKnowledgeType,
  type DedupeItem,
  type DedupeResult,
  KNOWLEDGE_TEXT_FIELDS,
  MAX_DEDUPE_ITEMS,
  type NearMatch,
} from "@winning/shared/knowledge/contract.js";
import type { DedupeBody } from "@winning/shared/knowledge/request.js";

export {
  type BulkKnowledgeType,
  type DedupeItem,
  type DedupeResult,
  KNOWLEDGE_TEXT_FIELDS,
  MAX_DEDUPE_ITEMS,
};

interface HashSource {
  title: string | null;
  content: string | null;
}

export interface DedupeDeps {
  /** 같은 knowledge_type 의 기존 행 전체(title, content 만). */
  existing: Array<{ id: string } & HashSource>;
  /**
   * 행 하나를 임베딩한다. 라우트가 buildKnowledgeSearchText 와 embedText 로 채운다.
   * 이 파일은 브라우저도 import 하므로 임베딩 모듈을 직접 끌어오지 않는다.
   */
  embed: (
    item: DedupeItem & { knowledge_type: BulkKnowledgeType },
  ) => Promise<number[]>;
  /** 임계값 이상인 기존 행을 유사도 내림차순으로 돌려준다(fn_knowledge_near_duplicates). */
  searchNear: (
    embedding: number[],
    minSimilarity: number,
  ) => Promise<NearMatch[]>;
}

// core 타입 환경에는 DOM도 Node 타입도 없다. 브라우저와 Node에 모두 있는 두 전역만 알려 준다.
declare const TextEncoder: new () => {
  encode(input: string): Uint8Array<ArrayBuffer>;
};
declare const crypto: {
  subtle: {
    digest(
      algorithm: "SHA-256",
      data: Uint8Array<ArrayBuffer>,
    ): Promise<ArrayBuffer>;
  };
};

function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{P}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 제목과 내용을 정확 일치 비교용 문자열로 접는다. */
export function normalizeForHash(title: string, content: string): string {
  return `${normalizeText(title)}\n${normalizeText(content)}`;
}

/**
 * 정규화한 제목과 내용의 SHA-256 hex. Web Crypto(crypto.subtle)를 써서 브라우저와
 * node 양쪽에서 같은 값을 낸다.
 */
export async function contentHash(
  title: string,
  content: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(normalizeForHash(title, content));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * 1차 정확 일치. 기존 행 전체의 해시를 메모리에서 한 번 계산해 신규 행마다 대조한다.
 * 같은 knowledge_type 행이 수천 건 수준이라 DB 쪽 해시 컬럼 없이도 충분하다.
 */
export async function matchExactDuplicates<
  E extends HashSource & { id: string },
>(
  items: Array<{ rowNo: number } & HashSource>,
  existing: E[],
): Promise<
  Array<{ rowNo: number; exact: Array<{ id: string; title: string }> }>
> {
  const byHash = new Map<string, Array<{ id: string; title: string }>>();
  for (const row of existing) {
    const hash = await contentHash(row.title ?? "", row.content ?? "");
    const bucket = byHash.get(hash) ?? [];
    bucket.push({ id: row.id, title: row.title ?? "" });
    byHash.set(hash, bucket);
  }

  const results: Array<{
    rowNo: number;
    exact: Array<{ id: string; title: string }>;
  }> = [];
  for (const item of items) {
    const hash = await contentHash(item.title ?? "", item.content ?? "");
    results.push({ rowNo: item.rowNo, exact: byHash.get(hash) ?? [] });
  }
  return results;
}

/**
 * 근사 중복 판정 기준 코사인 유사도. 정책값이다.
 * 근거: 2026 RAG 중복 감지 관행(정확 해시 1차, 임베딩 0.95 2차), 검토 문서 2026-10-07.
 */
export const KNOWLEDGE_NEAR_DUPLICATE_THRESHOLD = 0.95;

/**
 * 2단계 중복 감지. 1차는 정규화 해시 정확 일치, 2차는 임베딩 근사 일치다.
 * 근사 목록에서는 이미 정확 일치로 잡힌 행과, 수정 행 자기 자신(item.id)을 뺀다.
 */
export async function detectKnowledgeDuplicates(
  body: DedupeBody,
  deps: DedupeDeps,
): Promise<DedupeResult[]> {
  const exactByRow = await matchExactDuplicates(body.items, deps.existing);
  const results: DedupeResult[] = [];
  for (const [index, item] of body.items.entries()) {
    const selfId = item.id ?? null;
    const exact = (exactByRow[index]?.exact ?? []).filter(
      (match) => match.id !== selfId,
    );
    const exactIds = new Set(exact.map((match) => match.id));
    const embedding = await deps.embed({
      ...item,
      knowledge_type: body.knowledgeType,
    });
    const near = (
      await deps.searchNear(embedding, KNOWLEDGE_NEAR_DUPLICATE_THRESHOLD)
    ).filter((match) => match.id !== selfId && !exactIds.has(match.id));
    results.push({ rowNo: item.rowNo, exact, near });
  }
  return results;
}
