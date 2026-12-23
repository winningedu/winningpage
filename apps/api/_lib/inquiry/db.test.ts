// 세션 기본 정보 갱신 테스트. 갱신 때 성장설계 회차 연결도 최신 완료 회차로 다시 채운다.
import { describe, expect, it, vi } from "vitest";
import {
  createSession,
  updateSessionInfo,
  upsertDraftSubmission,
} from "#api/_lib/inquiry/db.js";

function updateDb() {
  const maybeSingle = vi.fn(async () => ({ data: { id: "s1" }, error: null }));
  const chain = {
    eq: vi.fn(() => chain),
    select: vi.fn(() => chain),
    maybeSingle,
  };
  const update = vi.fn(() => chain);
  const from = vi.fn(() => ({ update }));
  return { db: { from } as never, update, from };
}

const info = {
  gradeLabel: "고2",
  semester: 1,
  career: "의사",
  area: "subject",
  subject: "생명과학",
  activityName: null,
} as never;

const clubInfo = {
  gradeLabel: "고2",
  semester: 1,
  career: "의사",
  area: "club",
  subject: null,
  activityName: "과학반",
} as never;

describe("영역 컬럼 저장", () => {
  it("갱신은 area, subject, activity_name 을 함께 쓴다", async () => {
    const { db, update } = updateDb();
    await updateSessionInfo(
      db,
      "u1",
      "s1",
      clubInfo,
      null,
      "2026-10-14T00:00:00Z",
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        area: "club",
        subject: null,
        activity_name: "과학반",
      }),
    );
  });

  it("생성은 area, subject, activity_name 을 함께 넣는다", async () => {
    const single = vi.fn(async () => ({ data: { id: "s2" }, error: null }));
    const chain = { select: vi.fn(() => chain), single };
    const insert = vi.fn(() => chain);
    const db = { from: vi.fn(() => ({ insert })) } as never;
    await createSession(db, "u1", clubInfo, null, "2026-10-14T00:00:00Z");
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        area: "club",
        subject: null,
        activity_name: "과학반",
      }),
    );
  });
});

describe("updateSessionInfo", () => {
  it("최신 완료 회차 id 로 growth_report_id 를 다시 채운다", async () => {
    const { db, update, from } = updateDb();
    await updateSessionInfo(db, "u1", "s1", info, "g9", "2026-10-14T00:00:00Z");
    expect(from).toHaveBeenCalledWith("inquiry_sessions");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        grade_label: "고2",
        subject: "생명과학",
        growth_report_id: "g9",
        last_activity_at: "2026-10-14T00:00:00Z",
      }),
    );
  });

  it("완료 회차가 없으면 growth_report_id 를 null 로 비운다", async () => {
    const { db, update } = updateDb();
    await updateSessionInfo(db, "u1", "s1", info, null, "2026-10-14T00:00:00Z");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ growth_report_id: null }),
    );
  });
});

describe("upsertDraftSubmission 읽기 시작", () => {
  // inquiry_submissions 조회마다 결과를 늦게 줘서 두 읽기가 겹치는지 본다.
  function deferredDb() {
    const started: string[] = [];
    const resolvers: (() => void)[] = [];
    const wait = <T>(label: string, value: T) =>
      new Promise<T>((resolve) => {
        started.push(label);
        resolvers.push(() => resolve(value));
      });
    const draftChain = {
      eq: vi.fn(() => draftChain),
      maybeSingle: vi.fn(() => wait("draft", { data: null, error: null })),
    };
    const revisionChain = {
      eq: vi.fn(() => revisionChain),
      order: vi.fn(() => revisionChain),
      limit: vi.fn(() => revisionChain),
      maybeSingle: vi.fn(() =>
        wait("revision", { data: { revision: 4 }, error: null }),
      ),
    };
    const insertChain = {
      select: vi.fn(() => insertChain),
      single: vi.fn(async () => ({ data: { id: "new" }, error: null })),
    };
    const insert = vi.fn(() => insertChain);
    const from = vi.fn(() => ({
      select: vi.fn((columns: string) =>
        columns === "revision" ? revisionChain : draftChain,
      ),
      insert,
    }));
    return { db: { from } as never, started, resolvers, insert };
  }

  it("초안 조회와 최대 revision 조회를 함께 시작하고 새 초안은 최대값 + 1 이다", async () => {
    const { db, started, resolvers, insert } = deferredDb();
    const pending = upsertDraftSubmission(db, "u1", "s1", {} as never, {});
    await Promise.resolve();
    await Promise.resolve();
    expect([...started].sort()).toEqual(["draft", "revision"]);
    for (const release of resolvers) release();
    await pending;
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ revision: 5, is_draft: true }),
    );
  });
});
