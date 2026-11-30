import type { DedupeResult } from "../../../../../shared/knowledge/contract.js";

export type DedupeMap = ReadonlyMap<number, DedupeResult>;

export interface ParsedKnowledgeRow {
  /** 엑셀 행 번호. 헤더가 1행이라 첫 데이터 행이 2다. */
  rowNo: number;
  id: string | null;
  /** 파일에 있던 열만 담는다. 없는 열은 수정 때 기존 값을 지우지 않게 뺀다. */
  values: Record<string, unknown>;
  /** 정규화한 제목과 내용의 SHA-256. 파일 안 중복과 서버 정확 일치에 쓴다. */
  hash: string;
}

interface KnowledgeParseError {
  rowNo: number;
  reason: string;
}

export interface KnowledgeParseResult {
  inserts: ParsedKnowledgeRow[];
  updates: ParsedKnowledgeRow[];
  errors: KnowledgeParseError[];
}
