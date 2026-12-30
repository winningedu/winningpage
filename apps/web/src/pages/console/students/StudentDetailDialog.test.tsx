// W6a 학생 상세의 추가 반 구역(QA 65). 보기, 더하기, 빼기, 오류 문구를 창을 통해 검증한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

import StudentDetailDialog from "@/pages/console/students/StudentDetailDialog";
import { ToastProvider } from "@/pages/console/Toast";
import { homeroomMe, problem, stubApi } from "@/pages/console/testUtils";
import { ConsoleMeContext } from "@/pages/console/useConsoleMe";

const DETAIL_URL = "GET /api/console/students/detail?studentId=s1";

const SERVICE_KEYS = [
  "diagnosis",
  "goal",
  "growth",
  "performance",
  "selfeval",
  "inquiry",
];

const baseDetail = {
  studentId: "s1",
  name: "김서연",
  joinedAt: "2026-03-02T12:00:00Z",
  lastSeenAt: null,
  flagged: false,
  summaries: Object.fromEntries(SERVICE_KEYS.map((k) => [k, null])),
  enrollment: {
    grade: "고2",
    groupName: null,
    className: "3",
    classId: "c3",
    number: 1,
    homeroomName: "박지훈",
  },
  extraClasses: [] as { classId: string; className: string }[],
  canManageExtraClasses: false,
  history: [],
  services: Object.fromEntries(SERVICE_KEYS.map((k) => [k, false])),
  usage: [],
};

function renderDialog(me = homeroomMe) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ConsoleMeContext.Provider value={{ me, reload: async () => {} }}>
        <ToastProvider>
          <MemoryRouter>
            <StudentDetailDialog studentId="s1" onClose={() => {}} />
          </MemoryRouter>
        </ToastProvider>
      </ConsoleMeContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("번호가 비어 있을 때", () => {
  it("프리미엄 기관이면 머리말에 프리미엄 컨설턴트를 보인다", async () => {
    stubApi({ [DETAIL_URL]: { body: baseDetail } });
    renderDialog({
      ...homeroomMe,
      tenant: { ...homeroomMe.tenant, isPremium: true },
    });
    expect(await screen.findByText(/프리미엄 컨설턴트 박지훈/)).toBeTruthy();
  });

  it("머리말에 번호 미입력을 보인다", async () => {
    stubApi({
      [DETAIL_URL]: {
        body: {
          ...baseDetail,
          enrollment: { ...baseDetail.enrollment, number: null },
        },
      },
    });
    renderDialog();
    expect(
      await screen.findByText(/2학년 3반, 번호 미입력, 담임 선생님 박지훈/),
    ).toBeTruthy();
  });

  it("이력 표의 번호 칸에 번호 미입력을 보인다", async () => {
    stubApi({
      [DETAIL_URL]: {
        body: {
          ...baseDetail,
          history: [
            {
              schoolYear: 2026,
              grade: "고2",
              groupName: null,
              className: "3",
              number: null,
            },
            {
              schoolYear: 2025,
              grade: "고1",
              groupName: null,
              className: "5",
              number: 4,
            },
          ],
        },
      },
    });
    renderDialog();
    expect(await screen.findByText("번호 미입력")).toBeTruthy();
    expect(screen.getByText("4번")).toBeTruthy();
  });
});

describe("추가 반 구역", () => {
  it("추가 반이 없으면 안내 문구를 보인다", async () => {
    stubApi({ [DETAIL_URL]: { body: baseDetail } });
    renderDialog();
    expect(await screen.findByText("추가 반이 없어요")).toBeTruthy();
  });

  it("추가 반을 칩으로 나열하고 번호 미입력을 붙이며 관리 권한이 없으면 빼기 버튼이 없다", async () => {
    stubApi({
      [DETAIL_URL]: {
        body: {
          ...baseDetail,
          extraClasses: [
            { classId: "c5", className: "5" },
            { classId: "c7", className: "7" },
          ],
        },
      },
    });
    renderDialog();
    expect(await screen.findByText("추가 반 5")).toBeTruthy();
    expect(screen.getByText("추가 반 7")).toBeTruthy();
    expect(screen.getAllByText("번호 미입력")).toHaveLength(2);
    expect(screen.queryByText("추가 반이 없어요")).toBeNull();
    expect(screen.queryByRole("button", { name: /빼기/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "추가" })).toBeNull();
  });

  describe("관리 권한이 있을 때", () => {
    const klass = (id: string, name: string, grade: string | null) => ({
      id,
      grade,
      groupId: null,
      groupName: null,
      name,
      hasHomeroom: true,
    });
    const manageDetail = { ...baseDetail, canManageExtraClasses: true };
    const CLASSES_URL = "GET /api/console/classes";
    const DELETE_URL = "POST /api/console/students/extra-classes/delete";
    const ADD_URL = "POST /api/console/students/extra-classes";

    it("반을 골라 더하면 요청을 보내고 상세를 다시 읽어 새 칩을 보인다", async () => {
      let extras: { classId: string; className: string }[] = [];
      const calls = stubApi({
        [DETAIL_URL]: () => ({
          body: { ...manageDetail, extraClasses: extras },
        }),
        [CLASSES_URL]: {
          body: { classes: [klass("c3", "3", "고2"), klass("c5", "5", "고2")] },
        },
        [ADD_URL]: () => {
          extras = [{ classId: "c5", className: "5" }];
          return { body: { changed: true } };
        },
      });
      renderDialog();
      const select = await screen.findByLabelText("추가할 반");
      await screen.findByRole("option", { name: "5반" });
      fireEvent.change(select, { target: { value: "c5" } });
      fireEvent.click(screen.getByRole("button", { name: "추가" }));
      expect(
        await screen.findByRole("button", { name: "추가 반 5 빼기" }),
      ).toBeTruthy();
      expect(calls.find((c) => c.key === ADD_URL)?.body).toEqual({
        studentId: "s1",
        classId: "c5",
      });
    });

    it("후보는 기본 반, 이미 더한 반, 학년이 다른 반을 빼고 다학년 반은 넣는다", async () => {
      stubApi({
        [DETAIL_URL]: {
          body: {
            ...manageDetail,
            extraClasses: [{ classId: "c5", className: "5" }],
          },
        },
        [CLASSES_URL]: {
          body: {
            classes: [
              klass("c3", "3", "고2"),
              klass("c5", "5", "고2"),
              klass("c6", "6", "고2"),
              klass("c7", "7", "고1"),
              klass("cm", "특강", null),
            ],
          },
        },
      });
      renderDialog();
      await screen.findByRole("option", { name: "6반" });
      const names = screen.getAllByRole("option").map((o) => o.textContent);
      expect(names).toEqual(["반 선택", "6반", "특강반"]);
    });

    it("기본 반은 이름이 아니라 id로 빼서 이름과 그룹이 같은 다학년 반은 후보에 남는다", async () => {
      stubApi({
        [DETAIL_URL]: { body: manageDetail },
        [CLASSES_URL]: {
          body: {
            classes: [klass("c3", "3", "고2"), klass("cm", "3", null)],
          },
        },
      });
      renderDialog();
      await screen.findByRole("option", { name: "3반" });
      const options = screen.getAllByRole("option");
      expect(options.map((o) => o.textContent)).toEqual(["반 선택", "3반"]);
      expect(options[1]?.getAttribute("value")).toBe("cm");
    });

    it("학년이 없는 학생의 후보에는 학년 없는 반만 있다", async () => {
      stubApi({
        [DETAIL_URL]: {
          body: {
            ...manageDetail,
            enrollment: {
              ...manageDetail.enrollment,
              grade: null,
              classId: "cm",
            },
          },
        },
        [CLASSES_URL]: {
          body: {
            classes: [klass("c6", "6", "고2"), klass("cn", "특강", null)],
          },
        },
      });
      renderDialog();
      await screen.findByRole("option", { name: "특강반" });
      const names = screen.getAllByRole("option").map((o) => o.textContent);
      expect(names).toEqual(["반 선택", "특강반"]);
    });

    it("후보가 없으면 더할 수 있는 반이 없다고 알린다", async () => {
      stubApi({
        [DETAIL_URL]: { body: manageDetail },
        [CLASSES_URL]: { body: { classes: [klass("c3", "3", "고2")] } },
      });
      renderDialog();
      expect(await screen.findByText("더할 수 있는 반이 없어요")).toBeTruthy();
      expect(screen.queryByLabelText("추가할 반")).toBeNull();
    });

    it("빼기는 확인을 거친 뒤에만 요청하고 목록을 다시 읽는다", async () => {
      let extras = [{ classId: "c5", className: "5" }];
      const calls = stubApi({
        [DETAIL_URL]: () => ({
          body: { ...manageDetail, extraClasses: extras },
        }),
        [CLASSES_URL]: { body: { classes: [klass("c3", "3", "고2")] } },
        [DELETE_URL]: () => {
          extras = [];
          return { body: { changed: true } };
        },
      });
      renderDialog();
      fireEvent.click(
        await screen.findByRole("button", { name: "추가 반 5 빼기" }),
      );
      expect(await screen.findByText("5반을 추가 반에서 뺄까요?")).toBeTruthy();
      expect(calls.some((c) => c.key === DELETE_URL)).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "빼기" }));
      expect(await screen.findByText("추가 반이 없어요")).toBeTruthy();
      expect(calls.find((c) => c.key === DELETE_URL)?.body).toEqual({
        studentId: "s1",
        classId: "c5",
      });
    });

    it.each([
      [
        409,
        "EXTRA_CLASS_NEEDS_PRIMARY",
        "반 배정이 없는 학생은 추가 반을 더할 수 없어요",
      ],
      [400, "EXTRA_CLASS_IS_PRIMARY", "기본 반과 같은 반은 더할 수 없어요"],
      [400, "EXTRA_CLASS_GRADE_MISMATCH", "학년이 맞지 않는 반이에요"],
      [400, "INVALID_CLASS", "선택한 반을 찾을 수 없어요"],
      [404, "NOT_FOUND", "학생을 찾지 못했어요"],
      [
        500,
        "INTERNAL",
        "추가 반을 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ],
    ])(
      "더하기가 %i %s 로 실패하면 문구를 보인다",
      async (status, code, message) => {
        stubApi({
          [DETAIL_URL]: { body: manageDetail },
          [CLASSES_URL]: {
            body: {
              classes: [klass("c3", "3", "고2"), klass("c5", "5", "고2")],
            },
          },
          [ADD_URL]: problem(status, code, "서버 문구"),
        });
        renderDialog();
        await screen.findByRole("option", { name: "5반" });
        fireEvent.change(screen.getByLabelText("추가할 반"), {
          target: { value: "c5" },
        });
        fireEvent.click(screen.getByRole("button", { name: "추가" }));
        expect(await screen.findByText(message)).toBeTruthy();
      },
    );

    it("빼기가 실패해도 같은 문구를 보인다", async () => {
      stubApi({
        [DETAIL_URL]: {
          body: {
            ...manageDetail,
            extraClasses: [{ classId: "c5", className: "5" }],
          },
        },
        [CLASSES_URL]: { body: { classes: [klass("c3", "3", "고2")] } },
        [DELETE_URL]: problem(404, "NOT_FOUND"),
      });
      renderDialog();
      fireEvent.click(
        await screen.findByRole("button", { name: "추가 반 5 빼기" }),
      );
      fireEvent.click(await screen.findByRole("button", { name: "빼기" }));
      expect(await screen.findByText("학생을 찾지 못했어요")).toBeTruthy();
    });

    it("더하기를 두 번 눌러도 요청은 한 번만 보내고 성공 뒤 선택을 비운다", async () => {
      const calls = stubApi({
        [DETAIL_URL]: { body: manageDetail },
        [CLASSES_URL]: {
          body: { classes: [klass("c3", "3", "고2"), klass("c5", "5", "고2")] },
        },
        [ADD_URL]: { body: { changed: true } },
      });
      renderDialog();
      await screen.findByRole("option", { name: "5반" });
      const select = screen.getByLabelText("추가할 반") as HTMLSelectElement;
      fireEvent.change(select, { target: { value: "c5" } });
      const button = screen.getByRole("button", { name: "추가" });
      fireEvent.click(button);
      fireEvent.click(button);
      await waitFor(() => expect(select.value).toBe(""));
      expect(calls.filter((c) => c.key === ADD_URL)).toHaveLength(1);
      expect((button as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
