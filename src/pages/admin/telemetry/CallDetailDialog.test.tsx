// 호출 상세 창. 끊을 곳 없는 긴 기능 이름과 모델 이름이 창 밖으로 넘치지 않고, 본문이 길면 스크롤된다.

import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { CallItem } from "@/pages/admin/telemetry/api";
import CallDetailDialog from "@/pages/admin/telemetry/CallDetailDialog";

const LONG = "f".repeat(200);

const row: CallItem = {
  id: "c1",
  createdAt: "2026-10-07T01:00:00Z",
  startedAt: "2026-10-07T01:00:00Z",
  traceId: "t1",
  kind: "generate",
  service: "growth",
  feature: `feature${LONG}`,
  step: "6",
  callKey: "section:2-1",
  targetKind: null,
  targetId: null,
  profileId: null,
  model: `model${LONG}`,
  promptVersion: null,
  attempt: 2,
  retryReason: null,
  transportAttempt: 1,
  status: "ok",
  errorCode: null,
  errorMessage: null,
  finishReason: "STOP",
  tokens: { prompt: 10, output: 5, cached: null, thoughts: null, total: 15 },
  inputChars: null,
  outputChars: null,
  latencyMs: 100,
  validation: "ok",
  issueCodes: [],
};

describe("CallDetailDialog", () => {
  test("긴 제목과 설명이 break-words 로 줄바꿈된다", () => {
    render(<CallDetailDialog row={row} onClose={vi.fn()} />);

    expect(
      screen.getByText(`feature${LONG}`, { exact: false }).className,
    ).toContain("break-words");
    expect(
      screen.getByText(`model${LONG}`, { exact: false }).className,
    ).toContain("break-words");
  });

  test("값 목록은 max-h-[50vh] 스크롤 칸이다", () => {
    render(<CallDetailDialog row={row} onClose={vi.fn()} />);

    const list = screen.getByText("traceId").closest("dl");
    expect(list?.className).toContain("max-h-[50vh]");
    expect(list?.className).toContain("overflow-y-auto");
  });
});
