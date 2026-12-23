// notifyGrowthReportDone: 발행일과 시간대 읽기를 학부모 조회와 함께 시작하고, 오류는 읽던 순서대로 낸다.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecorder } from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  recipients: [] as unknown[],
  sent: [] as unknown[],
}));

vi.mock("#api/_lib/messaging/alimtalkSend.js", () => ({
  sendAndLog: async (arg: unknown) => {
    kit.sent.push(arg);
  },
}));
vi.mock("#api/_lib/goal/reportNotify.js", () => ({
  resolveParentRecipients: async () => kit.recipients,
}));

import { notifyGrowthReportDone } from "#api/_lib/growth/report/notify.js";

beforeEach(() => {
  kit.recipients = [];
  kit.sent = [];
});

function db(tables: Parameters<typeof createRecorder>[0]) {
  const recorder = createRecorder(tables);
  return { recorder, client: { from: recorder.from } as never };
}

describe("notifyGrowthReportDone 읽기", () => {
  it("학부모가 없으면 no_parent 이고 다른 읽기 오류는 응답에 쓰이지 않는다", async () => {
    const { client } = db({
      growth_reports: () => ({ data: null, error: { message: "down" } }),
      profiles: () => ({ data: null, error: { message: "down" } }),
    });
    expect(await notifyGrowthReportDone(client, "s1", "r1")).toEqual({
      sent: false,
      reason: "no_parent",
    });
  });

  it("학부모가 있으면 발행일, 시간대 읽기를 함께 시작했다가 문자를 보낸다", async () => {
    kit.recipients = [
      { parentPhone: "010", parentProfileId: "p1", studentName: "김학생" },
    ];
    const { recorder, client } = db({
      growth_reports: () => ({
        data: { issued_at: "2026-10-01T00:00:00Z" },
        error: null,
      }),
      profiles: () => ({ data: { time_zone: "Asia/Seoul" }, error: null }),
    });
    const outcome = await notifyGrowthReportDone(client, "s1", "r1");
    expect(outcome).toEqual({ sent: true, count: 1 });
    expect(recorder.queries.map((q) => q.table).sort()).toEqual([
      "growth_reports",
      "profiles",
    ]);
    expect(kit.sent).toHaveLength(1);
  });

  it("발행일 읽기 오류가 시간대 읽기 오류보다 먼저 나온다", async () => {
    kit.recipients = [
      { parentPhone: "010", parentProfileId: "p1", studentName: "김학생" },
    ];
    const { client } = db({
      growth_reports: () => ({ data: null, error: { message: "발행일 down" } }),
      profiles: () => ({ data: null, error: { message: "시간대 down" } }),
    });
    await expect(notifyGrowthReportDone(client, "s1", "r1")).rejects.toThrow(
      "growth_reports 조회 실패",
    );
  });
});
