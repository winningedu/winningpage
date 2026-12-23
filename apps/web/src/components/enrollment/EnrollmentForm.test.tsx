// 학년, 반, 번호 입력 폼. 학년도 전환 뒤 직접 입력(self-assign, 사 #109)과 마이페이지 수정요청(request-change, 사 #110)이 같이 쓴다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EnrollmentForm from "@/components/enrollment/EnrollmentForm";
import {
  problem,
  renderWithQuery,
  stubApi,
} from "@/components/enrollment/testUtils";

const auth = vi.hoisted(() => ({ session: null as unknown }));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: auth.session } }) },
  },
}));

const SELF_ASSIGN = "POST /api/enrollment/self-assign";
const REQUEST_CHANGE = "POST /api/enrollment/request-change";
const ASSIGNED = { body: { enrollmentId: "e-1", classId: "c-1", version: 1 } };
const CHANGED = { body: { changeId: "chg-1" } };

function renderForm(props: Partial<Parameters<typeof EnrollmentForm>[0]> = {}) {
  const onDone = vi.fn();
  renderWithQuery(
    <EnrollmentForm
      endpoint="self-assign"
      orgType="학교"
      initialGrade="고2"
      submitLabel="저장"
      onDone={onDone}
      {...props}
    />,
  );
  return { onDone };
}

function fill(grade: string, className: string, number: string) {
  fireEvent.change(screen.getByLabelText("학년"), { target: { value: grade } });
  fireEvent.change(screen.getByLabelText("반"), {
    target: { value: className },
  });
  fireEvent.change(screen.getByLabelText("번호"), {
    target: { value: number },
  });
}

const submit = (name = "저장") =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  auth.session = { access_token: "student-token", user: { id: "student-1" } };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EnrollmentForm - 스스로 입력(self-assign)", () => {
  it("입력한 학년, 반, 번호를 self-assign 으로 보내고 끝나면 onDone 을 부른다", async () => {
    const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
    const { onDone } = renderForm();

    fill("고3", "5", "12");
    submit();

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toEqual([
      {
        key: SELF_ASSIGN,
        authorization: "Bearer student-token",
        body: { grade: "고3", className: "5", number: 12 },
      },
    ]);
  });

  it("번호가 이미 쓰이면 서버 문구를 보이고 onDone 을 부르지 않는다", async () => {
    stubApi({
      [SELF_ASSIGN]: problem(409, "NUMBER_TAKEN", "이미 사용 중인 번호예요."),
    });
    const { onDone } = renderForm();

    fill("고2", "3", "12");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "이미 사용 중인 번호예요.",
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it("학년, 반, 번호 중 비운 칸이 있으면 보내지 않고 안내한다", async () => {
    const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
    renderForm();

    fill("고2", "", "12");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "학년, 반, 번호를 모두 입력해 주세요.",
    );
    expect(calls).toEqual([]);
  });

  it("보내는 동안 버튼이 잠기고, 끝나면 풀린다", async () => {
    let release: () => void = () => {};
    stubApi({ [SELF_ASSIGN]: ASSIGNED });
    const fetchStub = vi.mocked(fetch);
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const respond = fetchStub.getMockImplementation();
    fetchStub.mockImplementation(async (...args) => {
      await pending;
      return (respond as NonNullable<typeof respond>)(...args);
    });
    renderForm();

    fill("고2", "3", "12");
    submit();

    await waitFor(() => expect(screen.getByRole("button")).toBeDisabled());
    release();
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
  });
});

describe("EnrollmentForm - 반 이름", () => {
  it.each(["반", "0", "00반"])(
    "반 %s 는 올바른 반이 아니므로 보내지 않고 안내한다",
    async (bad) => {
      const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
      renderForm({ orgType: "캠퍼스" });

      fill("고2", bad, "12");
      submit();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
      );
      expect(calls).toEqual([]);
    },
  );

  it.each([
    [" 03반 ", "3"],
    ["A반", "A"],
    ["B 반", "B"],
  ])("반 '%s' 은 '%s' 로 보낸다", async (raw, want) => {
    const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
    renderForm();

    fill("고2", raw, "12");
    submit();

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toMatchObject({ className: want });
  });
});

describe("EnrollmentForm - 실패와 입력 검사", () => {
  it("요청이 예외로 끝나면 실패 문구를 보이고 버튼을 다시 누를 수 있다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    renderForm();

    fill("고2", "3", "12");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    );
    expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  });

  it("본문 없는 서버 오류는 일반 실패 문구를 보인다", async () => {
    stubApi({ [SELF_ASSIGN]: { status: 502, body: {} } });
    renderForm();

    fill("고2", "3", "12");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    );
  });

  it("로그인 세션이 없으면 보내지 않고 로그인을 안내한다", async () => {
    auth.session = null;
    const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
    renderForm();

    fill("고2", "3", "12");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "로그인이 필요해요.",
    );
    expect(calls).toEqual([]);
  });

  it.each(["1e1", "12abc", "0x5", "-3", "1.5"])(
    "번호 %s 는 숫자가 아니므로 보내지 않는다",
    async (bad) => {
      const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
      renderForm();

      fill("고2", "3", bad);
      submit();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "번호는 숫자로 입력해 주세요.",
      );
      expect(calls).toEqual([]);
    },
  );
});

describe("EnrollmentForm - 그룹 칸", () => {
  it("학교가 아니면 그룹 칸이 보이고 입력한 그룹 이름을 함께 보낸다", async () => {
    const calls = stubApi({ [SELF_ASSIGN]: ASSIGNED });
    renderForm({ orgType: "사기업" });

    fireEvent.change(screen.getByLabelText("그룹(선택)"), {
      target: { value: "A그룹" },
    });
    fill("고2", "3", "12");
    submit();

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toMatchObject({ groupName: "A그룹" });
  });

  it("학교이면 그룹 칸이 없다", () => {
    stubApi({});
    renderForm();

    expect(screen.queryByLabelText("그룹(선택)")).not.toBeInTheDocument();
  });
});

describe("EnrollmentForm - 수정요청(request-change)", () => {
  it("request-change 로 보낸다", async () => {
    const calls = stubApi({ [REQUEST_CHANGE]: CHANGED });
    renderForm({ endpoint: "request-change", submitLabel: "수정요청하기" });

    fill("고3", "1", "4");
    submit("수정요청하기");

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.key).toBe(REQUEST_CHANGE);
  });
});
