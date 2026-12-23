// useAdmissionCascade: 대학, 학과, 전형 행, 컷 조회 상태와 컷 오류 신호(F-22) 계약.
// 옛 diagnosisAdmissionCuts.sentinel.test.ts 의 소스 문자열 단언이 지키던 계약을 동작으로 확인한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  universities: vi.fn(),
  departments: vi.fn(),
  tracks: vi.fn(),
  cuts: vi.fn(),
}));

vi.mock("@/lib/diagnosisAdmissionMasterQueries", () => ({
  fetchAdmissionUniversities: mocks.universities,
  fetchAdmissionDepartments: mocks.departments,
  fetchAdmissionTrackRows: mocks.tracks,
}));
vi.mock("@/lib/diagnosisAdmissionCuts", async () => {
  const { ADMISSION_FETCH_ERROR } = await import(
    "@/data/diagnosisScoringTable.js"
  );
  return { ADMISSION_FETCH_ERROR, fetchAdmissionCuts: mocks.cuts };
});

import { ADMISSION_FETCH_ERROR } from "@/data/diagnosisScoringTable.js";
import {
  type CascadeValue,
  useAdmissionCascade,
} from "@/hooks/useAdmissionCascade";

const FULL: CascadeValue = {
  university: "가대학",
  department: "가학과",
  admissionType: "교과",
  detailType: "일반전형",
};

const CUT = { cut50: 2.1, cut70: 2.9, finalAvg: null, year: 2025 };

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function render(initial: CascadeValue | null) {
  return renderHook(({ value }) => useAdmissionCascade(value), {
    initialProps: { value: initial },
    wrapper: wrapper(),
  });
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.universities.mockResolvedValue({
    data: [{ university_key: "u1", university_name: "가대학" }],
    error: null,
  });
  mocks.departments.mockResolvedValue({
    data: [{ department_key: "d1", department_name: "가학과" }],
    error: null,
  });
  mocks.tracks.mockResolvedValue({
    data: [
      {
        result_year: 2025,
        main_track: "교과",
        admission_track: "일반전형",
        subject_reflection: null,
        grade_50: 2.1,
        grade_70: 2.9,
      },
    ],
    error: null,
  });
  mocks.cuts.mockResolvedValue(CUT);
});

describe("옵션 조회", () => {
  it("대학 목록을 받아 첫 단계 옵션으로 내고, 로딩이 끝나면 loading 이 꺼진다", async () => {
    const { result } = render(null);
    await waitFor(() =>
      expect(result.current.levels[0]?.options).toEqual(["가대학"]),
    );
    expect(result.current.levels[0]?.loading).toBe(false);
    expect(result.current.levels[0]?.error).toBeNull();
  });

  it("대학 조회가 실패하면 error 를 내고 onRetry 로 다시 받아 온다", async () => {
    const failure = new Error("network");
    mocks.universities.mockResolvedValueOnce({ data: [], error: failure });
    const { result } = render(null);
    await waitFor(() => expect(result.current.levels[0]?.error).toBeTruthy());
    expect(result.current.levels[0]?.options).toEqual([]);

    act(() => result.current.levels[0]?.onRetry?.());
    await waitFor(() =>
      expect(result.current.levels[0]?.options).toEqual(["가대학"]),
    );
    expect(result.current.levels[0]?.error).toBeNull();
  });

  it("대학을 고르면 학과를, 학과까지 고르면 전형 옵션을 받아 온다", async () => {
    const { result } = render({ university: "가대학", department: "가학과" });
    await waitFor(() =>
      expect(result.current.levels[2]?.options).toEqual(["교과"]),
    );
    expect(mocks.departments).toHaveBeenCalledWith("u1", expect.anything());
    expect(mocks.tracks).toHaveBeenCalledWith("u1", "d1", expect.anything());
    expect(result.current.levels[1]?.options).toEqual(["가학과"]);
  });

  it("조회에 취소 신호를 넘긴다", async () => {
    render(FULL);
    await waitFor(() => expect(mocks.cuts).toHaveBeenCalled());
    expect(mocks.universities.mock.calls[0]?.[0]).toBeInstanceOf(AbortSignal);
    expect(mocks.departments.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
    expect(mocks.tracks.mock.calls[0]?.[2]).toBeInstanceOf(AbortSignal);
    expect(mocks.cuts.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
  });
});

describe("컷 조회와 오류 신호", () => {
  it("4단이 정해지면 컷을 받아 admissionMeta 의 연도를 낸다", async () => {
    const { result } = render(FULL);
    await waitFor(() => expect(result.current.cuts).toEqual(CUT));
    expect(result.current.cutsError).toBe(false);
    expect(result.current.admissionMeta).toEqual({ year: 2025 });
    expect(mocks.cuts).toHaveBeenCalledWith(
      {
        universityKey: "u1",
        departmentKey: "d1",
        mainTrack: "교과",
        admissionTrack: "일반전형",
        subjectReflection: null,
      },
      expect.any(AbortSignal),
    );
  });

  it("조회 실패 센티널은 cutsError true 와 cuts null 로 바뀐다(센티널이 상태로 새지 않는다)", async () => {
    mocks.cuts.mockResolvedValue(ADMISSION_FETCH_ERROR);
    const { result } = render(FULL);
    await waitFor(() => expect(result.current.cutsError).toBe(true));
    expect(result.current.cuts).toBeNull();
    expect(result.current.admissionMeta).toBeNull();
  });

  it("컷이 없는 정상 조회(null)는 오류가 아니다", async () => {
    mocks.cuts.mockResolvedValue(null);
    const { result } = render(FULL);
    await waitFor(() => expect(mocks.cuts).toHaveBeenCalled());
    await waitFor(async () => {
      expect((await result.current.awaitCuts()).cutsError).toBe(false);
    });
    expect(result.current.cuts).toBeNull();
    expect(result.current.cutsError).toBe(false);
  });

  it("조회 함수가 예외를 던져도 cutsError true 로 접는다", async () => {
    mocks.cuts.mockRejectedValue(new Error("broken contract"));
    const { result } = render(FULL);
    await waitFor(() => expect(result.current.cutsError).toBe(true));
    expect(result.current.cuts).toBeNull();
  });

  it("선택이 바뀌어 4단이 깨지면 오류 상태를 되돌린다", async () => {
    mocks.cuts.mockResolvedValue(ADMISSION_FETCH_ERROR);
    const { result, rerender } = render(FULL);
    await waitFor(() => expect(result.current.cutsError).toBe(true));

    const { detailType: _omitted, ...incomplete } = FULL;
    rerender({ value: incomplete });
    await waitFor(() => expect(result.current.cutsError).toBe(false));
    expect(result.current.cuts).toBeNull();
  });

  it("입력이 바뀌면 이전 결과를 보여 주지 않는다", async () => {
    const { result, rerender } = render(FULL);
    await waitFor(() => expect(result.current.cuts).toEqual(CUT));

    mocks.cuts.mockReturnValue(new Promise(() => {}));
    rerender({ value: { ...FULL, detailType: "다른전형" } });
    await waitFor(() => expect(mocks.cuts).toHaveBeenCalledTimes(2));
    expect(result.current.cuts).toBeNull();
    expect(result.current.cutsError).toBe(false);
  });

  it("조회 중에 입력이 바뀌면 이전 요청을 취소한다", async () => {
    mocks.cuts.mockReturnValue(new Promise(() => {}));
    const { rerender } = render(FULL);
    await waitFor(() => expect(mocks.cuts).toHaveBeenCalledTimes(1));
    const firstSignal = mocks.cuts.mock.calls[0]?.[1] as AbortSignal;

    rerender({ value: { ...FULL, detailType: "다른전형" } });
    await waitFor(() => expect(mocks.cuts).toHaveBeenCalledTimes(2));
    expect(firstSignal.aborted).toBe(true);
  });
});

describe("awaitCuts (제출 직전 확정값)", () => {
  it("진행 중인 조회가 끝날 때까지 기다린 뒤 확정 컷을 돌려준다", async () => {
    let finish: (value: typeof CUT) => void = () => {};
    mocks.cuts.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = render(FULL);
    await waitFor(() => expect(mocks.cuts).toHaveBeenCalled());

    const pending = result.current.awaitCuts();
    finish(CUT);
    expect(await pending).toEqual({ cuts: CUT, cutsError: false });
  });

  it("조회 실패는 cutsError true 로 돌려준다", async () => {
    mocks.cuts.mockResolvedValue(ADMISSION_FETCH_ERROR);
    const { result } = render(FULL);
    await waitFor(() => expect(result.current.cutsError).toBe(true));
    expect(await result.current.awaitCuts()).toEqual({
      cuts: null,
      cutsError: true,
    });
  });

  it("4단이 덜 찼으면 기다릴 것 없이 null, false 다", async () => {
    const { result } = render({ university: "가대학" });
    expect(await result.current.awaitCuts()).toEqual({
      cuts: null,
      cutsError: false,
    });
  });
});
