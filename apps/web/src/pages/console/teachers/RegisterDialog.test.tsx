// W14b 개별 등록. 이름과 전화번호는 필수, 학년그룹과 반은 여러 줄(교 #115, #219). 결과는 같은 창에서 알린다.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  download: vi.fn(async () => {}),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock("@/pages/console/teachers/issuedFile", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/pages/console/teachers/issuedFile")
  >()),
  downloadIssuedFile: mocks.download,
}));

import RegisterDialog from "@/pages/console/teachers/RegisterDialog";
import {
  homeroomMe,
  problem,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const GROUPS = { groups: [{ id: "g-a", name: "A레벨", studentCount: 3 }] };
const EXISTING = [
  {
    id: "t-park",
    name: "박지훈",
    role: "homeroom" as const,
    status: "active" as const,
    hasAccount: true,
    activeStudents: 58,
    classes: [],
  },
];

const ACADEMY_ME = {
  ...homeroomMe,
  tenant: { ...homeroomMe.tenant, orgType: "사기업" },
};

function open(me = homeroomMe) {
  const onClose = vi.fn();
  const onDone = vi.fn();
  renderRoutes(
    [
      {
        path: "/",
        element: (
          <RegisterDialog
            existing={EXISTING}
            onDone={onDone}
            onClose={onClose}
          />
        ),
      },
    ],
    "/",
    me,
  );
  return { onClose, onDone };
}

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("W14b 개별 등록 다학년", () => {
  it("학원은 다학년을 골라 grade null 로 등록하고 안내 파일에는 다학년이 적힌다", async () => {
    const calls = stubApi({
      "GET /api/console/groups": { body: GROUPS },
      "POST /api/console/teachers/register": {
        body: {
          teacherId: "t-new",
          loginId: "SM26HB83W2RF7H",
          verdict: "created",
          tempPassword: "Ab3!xYz9Qk",
        },
      },
    });
    open(ACADEMY_ME);

    expect(await screen.findByText("개별 등록")).toBeTruthy();
    expect(
      screen.getByText("학년이 섞여 있으면 다학년을 선택하여 주세요"),
    ).toBeTruthy();
    fill("이름", "윤서진");
    fill("전화번호", "010-5678-1234");
    fireEvent.change(screen.getByLabelText("학년"), {
      target: { value: "mixed" },
    });
    fill("반", "A반");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));

    expect(await screen.findByText("SM26HB83W2RF7H")).toBeTruthy();
    expect(calls.find((c) => c.key.startsWith("POST"))?.body).toEqual({
      name: "윤서진",
      phone: "010-5678-1234",
      classes: [{ grade: null, name: "A" }],
    });
    fireEvent.click(screen.getByRole("button", { name: "안내 파일 내려받기" }));
    await waitFor(() =>
      expect(mocks.download).toHaveBeenCalledWith([
        expect.objectContaining({ grade: "다학년", className: "A반" }),
      ]),
    );
  });

  it("학교는 다학년 선택지도 안내 문구도 없다", async () => {
    stubApi({ "GET /api/console/groups": { body: GROUPS } });
    open();

    await screen.findByText("개별 등록");
    expect(
      within(screen.getByLabelText("학년"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).not.toContain("다학년");
    expect(screen.queryByText(/다학년을 선택하여/)).toBeNull();
  });
});

describe("W14b 개별 등록", () => {
  it("이름과 전화번호가 있어야 등록하고 새 계정이면 아이디와 안내 파일을 보인다", async () => {
    const calls = stubApi({
      "GET /api/console/groups": { body: GROUPS },
      "POST /api/console/teachers/register": {
        body: {
          teacherId: "t-new",
          loginId: "SM26HB83W2RF7H",
          verdict: "created",
          tempPassword: "Ab3!xYz9Qk",
        },
      },
    });
    const { onDone } = open();

    expect(await screen.findByText("개별 등록")).toBeTruthy();
    const submit = screen.getByRole("button", { name: "등록" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);

    fill("이름", "윤서진");
    fill("전화번호", "010-5678-1234");
    fireEvent.change(screen.getByLabelText("학년"), {
      target: { value: "고3" },
    });
    fill("반", "2반");
    fireEvent.click(submit);

    expect(await screen.findByText("SM26HB83W2RF7H")).toBeTruthy();
    expect(calls.find((c) => c.key.startsWith("POST"))?.body).toEqual({
      name: "윤서진",
      phone: "010-5678-1234",
      classes: [{ grade: "고3", name: "2" }],
    });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Ab3!xYz9Qk")).toBeNull();
    expect(
      screen.getByText("카카오톡으로 아이디와 비밀번호 전달을 시도합니다."),
    ).toBeTruthy();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "LI" &&
          el.textContent === "윤서진 선생님, 아이디 SM26HB83W2RF7H",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "안내 파일 내려받기" }));
    await waitFor(() =>
      expect(mocks.download).toHaveBeenCalledWith([
        {
          name: "윤서진",
          phoneLast4: "1234",
          grade: "3학년",
          className: "2반",
          loginId: "SM26HB83W2RF7H",
          tempPassword: "Ab3!xYz9Qk",
        },
      ]),
    );
  });
});

describe("W14b 결과 상태", () => {
  it("이미 등록된 사람이면 담당 반을 추가했다고 이름과 반으로 알리고 안내 파일은 없다", async () => {
    stubApi({
      "GET /api/console/groups": { body: GROUPS },
      "POST /api/console/teachers/register": {
        body: {
          teacherId: "t-park",
          loginId: "SM26HB83K7MPQ2",
          verdict: "classes_added",
        },
      },
    });
    open();

    await screen.findByText("개별 등록");
    fill("이름", "박지훈");
    fill("전화번호", "01012345678");
    fireEvent.change(screen.getByLabelText("학년"), {
      target: { value: "고3" },
    });
    fill("반", "2");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));

    expect(
      await screen.findByRole("heading", { name: "담당 반을 추가했어요" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "박지훈 선생님의 담당 반에 3학년 2반을 추가했어요. 새 아이디는 만들지 않았어요",
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "안내 파일 내려받기" }),
    ).toBeNull();
  });

  it("서버가 전화번호 중복이나 담임 선생님 있는 반을 거절하면 그 문구를 창에 보이고 입력은 남는다", async () => {
    stubApi({
      "GET /api/console/groups": { body: GROUPS },
      "POST /api/console/teachers/register": problem(
        409,
        "PHONE_IN_USE",
        "다른 이름의 선생님이 이미 쓰는 전화번호입니다.",
        { existingLoginId: "SM26HB83K7MPQ2" },
      ),
    });
    open();

    await screen.findByText("개별 등록");
    fill("이름", "한소율");
    fill("전화번호", "010-1234-5678");
    fireEvent.click(screen.getByRole("button", { name: "등록" }));

    expect(
      await screen.findByText(
        "다른 이름의 선생님이 이미 쓰는 전화번호입니다. 기존 아이디는 SM26HB83K7MPQ2 예요",
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText("이름") as HTMLInputElement).value).toBe(
      "한소율",
    );
  });

  it("이름이 같은 선생님이 있으면 같은 이름 안내를 보인다", async () => {
    stubApi({ "GET /api/console/groups": { body: GROUPS } });
    open();

    await screen.findByText("개별 등록");
    expect(screen.queryByText(/이름이 같은 선생님이 이미 있어요/)).toBeNull();
    fill("이름", "박지훈");

    expect(screen.getByText(/이름이 같은 선생님이 이미 있어요/)).toBeTruthy();
  });

  it("학년-반 추가로 줄을 늘려 여러 반을 보내고 덜 채운 줄은 서버를 부르지 않는다", async () => {
    const calls = stubApi({
      "GET /api/console/groups": { body: GROUPS },
      "POST /api/console/teachers/register": {
        body: {
          teacherId: "t",
          loginId: "SM26HB83AAAAAA",
          verdict: "classes_added",
        },
      },
    });
    open();

    await screen.findByText("개별 등록");
    fill("이름", "박지훈");
    fill("전화번호", "01012345678");
    fireEvent.click(screen.getByRole("button", { name: "학년-반 추가" }));
    const grades = screen.getAllByLabelText("학년");
    const names = screen.getAllByLabelText("반");
    expect(grades).toHaveLength(2);
    fireEvent.change(grades[0] as HTMLElement, { target: { value: "고2" } });
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    expect(
      await screen.findByText("학년과 반을 함께 입력해 주세요"),
    ).toBeTruthy();
    expect(calls.filter((c) => c.key.startsWith("POST"))).toHaveLength(0);

    fireEvent.change(names[0] as HTMLElement, { target: { value: "3" } });
    fireEvent.change(grades[1] as HTMLElement, { target: { value: "고2" } });
    fireEvent.change(names[1] as HTMLElement, { target: { value: "5" } });
    fireEvent.change(
      within(screen.getByRole("dialog")).getAllByLabelText(
        "그룹",
      )[1] as HTMLElement,
      { target: { value: "g-a" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "등록" }));

    await waitFor(() =>
      expect(calls.find((c) => c.key.startsWith("POST"))?.body).toEqual({
        name: "박지훈",
        phone: "01012345678",
        classes: [
          { grade: "고2", name: "3" },
          { grade: "고2", name: "5", groupId: "g-a" },
        ],
      }),
    );
  });
});
