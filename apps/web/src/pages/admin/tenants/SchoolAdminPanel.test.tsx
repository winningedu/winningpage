import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/pages/admin/tenants/api", () => ({
  fetchSchoolAdmins: vi.fn(),
  issueSchoolAdmin: vi.fn(),
}));

import { Toaster } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";
import * as api from "@/pages/admin/tenants/api";
import SchoolAdminPanel from "@/pages/admin/tenants/SchoolAdminPanel";

const ADMIN = {
  id: "t-1",
  name: "박관리",
  phone: "01099998888",
  landline: "0212345678",
  email: "park@example.com",
  position: "교감",
  loginId: "ABCD2345XY7Z9K",
  status: "active" as const,
  issuedAt: "2026-11-05T05:00:00Z",
  canceledAt: null,
};
const CANCELED = {
  ...ADMIN,
  id: "t-2",
  name: "최취소",
  loginId: null,
  status: "inactive" as const,
  canceledAt: "2026-10-21T05:00:00Z",
};

// 지금 메뉴의 편집 권한. 기본은 edit 이고, view 시험에서만 끈다.
let canEdit = true;

beforeEach(() => {
  canEdit = true;
  vi.resetAllMocks();
  vi.mocked(api.fetchSchoolAdmins).mockResolvedValue({
    address: "서울시 중구 1",
    items: [ADMIN, CANCELED],
  });
});

function withQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <SectionEditAccessProvider value={canEdit}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </SectionEditAccessProvider>
  );
}

function renderPanel() {
  return render(
    withQuery(<SchoolAdminPanel tenantId="tenant-7" tenantName="한빛고" />),
  );
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("SchoolAdminPanel", () => {
  test("목록을 기다리는 동안 빈 목록 문구 대신 표 스켈레톤을 보인다", async () => {
    let release: () => void = () => {};
    vi.mocked(api.fetchSchoolAdmins).mockImplementation(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { address: "서울시 중구 1", items: [ADMIN] };
    });
    renderPanel();

    expect(
      screen.getByRole("status", {
        name: "전체 관리자 목록을 불러오는 중입니다.",
      }),
    ).toBeTruthy();
    expect(screen.queryByText("발급한 전체 관리자가 없습니다.")).toBeNull();

    release();
    expect(await screen.findByText("박관리")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("발급하면 목록이 스켈레톤을 거쳐 새로 받은 행으로 바뀐다", async () => {
    vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
      loginId: "NEWLOGIN2345AB",
      tempPassword: "Tmp-pass-1",
    });
    renderPanel();
    await screen.findByText("박관리");
    let release: () => void = () => {};
    vi.mocked(api.fetchSchoolAdmins).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { address: "서울시 중구 1", items: [ADMIN, CANCELED] };
    });
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    // 임시 비밀번호 모달이 뒤쪽을 가리므로 hidden 도 함께 찾는다.
    expect(
      await screen.findByRole("status", {
        name: "전체 관리자 목록을 불러오는 중입니다.",
        hidden: true,
      }),
    ).toBeTruthy();
    expect(screen.queryByText("박관리")).toBeNull();

    release();
    expect(await screen.findByText("최취소")).toBeTruthy();
  });

  test("전체 관리자 목록에 주소, 발급일, 등록취소일을 읽기로만 보여준다", async () => {
    renderPanel();

    expect(await screen.findByText("박관리")).toBeTruthy();
    expect(api.fetchSchoolAdmins).toHaveBeenCalledWith(
      "tenant-7",
      expect.any(AbortSignal),
    );
    const row = screen.getByText("박관리").closest("tr") as HTMLElement;
    expect(within(row).getByText("서울시 중구 1")).toBeTruthy();
    expect(within(row).getByText("ABCD2345XY7Z9K")).toBeTruthy();
    expect(within(row).getByText("2026. 11. 5.")).toBeTruthy();
    const canceled = screen.getByText("최취소").closest("tr") as HTMLElement;
    expect(within(canceled).getByText("2026. 10. 21.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "주소" })).toBeNull();
    expect(
      screen.getByText("취소와 재발급은 본사 대행으로 해 주세요."),
    ).toBeTruthy();
  });

  test("열 머리글은 scope col 을 가진다", async () => {
    renderPanel();
    await screen.findByText("박관리");
    expect(screen.getByRole("columnheader", { name: "이름" })).toHaveAttribute(
      "scope",
      "col",
    );
  });

  test("발급 폼의 기관 칸은 읽기 전용 기관 이름이고 입력한 값을 tenantId 와 함께 보낸다", async () => {
    vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
      loginId: "NEWLOGIN2345AB",
      tempPassword: "Tmp-pass-1",
    });
    renderPanel();
    await screen.findByText("박관리");

    expect((screen.getByLabelText("기관") as HTMLInputElement).value).toBe(
      "한빛고",
    );
    expect((screen.getByLabelText("기관") as HTMLInputElement).readOnly).toBe(
      true,
    );
    fill("이름", "  김새로 ");
    fill("전화번호", "010-1111-2222");
    fill("일반전화", "02-111-2222");
    fill("담당 이메일", "new@example.com");
    fill("직책", "행정실장");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    await waitFor(() =>
      expect(api.issueSchoolAdmin).toHaveBeenCalledWith({
        tenantId: "tenant-7",
        name: "김새로",
        phone: "010-1111-2222",
        landline: "02-111-2222",
        email: "new@example.com",
        position: "행정실장",
      }),
    );
  });

  test("끊을 곳 없는 긴 아이디와 임시 비밀번호가 모달 밖으로 넘치지 않는다", async () => {
    const long = "L".repeat(200);
    vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
      loginId: `id${long}`,
      tempPassword: `pw${long}`,
    });
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    const dialog = await screen.findByRole("alertdialog");
    for (const text of [`id${long}`, `pw${long}`]) {
      const span = within(dialog).getByText(text);
      expect(span.className).toContain("min-w-0");
      expect(span.className).toContain("break-all");
    }
  });

  test("임시 비밀번호는 모달에 한 번만 보이고 닫으면 다시 볼 수 없다", async () => {
    vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
      loginId: "NEWLOGIN2345AB",
      tempPassword: "Tmp-pass-1",
    });
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("NEWLOGIN2345AB")).toBeTruthy();
    expect(within(dialog).getByText("Tmp-pass-1")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByText("Tmp-pass-1")).toBeNull();
    // 발급 뒤 목록을 다시 불러오고 입력칸은 비워진다.
    await waitFor(() => expect(api.fetchSchoolAdmins).toHaveBeenCalledTimes(2));
    expect((screen.getByLabelText("이름") as HTMLInputElement).value).toBe("");
  });

  test("임시 비밀번호 모달은 제목을 접근 가능한 이름으로 가진 alertdialog 다", async () => {
    vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
      loginId: "NEWLOGIN2345AB",
      tempPassword: "Tmp-pass-1",
    });
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    expect(
      await screen.findByRole("alertdialog", {
        name: "전체 관리자를 발급했습니다",
      }),
    ).toBeTruthy();
  });

  test("임시 비밀번호 모달은 Esc 와 바깥 누름으로 닫히지 않고 확인으로만 닫힌다", async () => {
    vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
      loginId: "NEWLOGIN2345AB",
      tempPassword: "Tmp-pass-1",
    });
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));
    const dialog = await screen.findByRole("alertdialog");

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.pointerUp(document.body);
    fireEvent.mouseUp(document.body);
    fireEvent.click(document.body);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(within(dialog).getByText("Tmp-pass-1")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "확인" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  test("발급이 실패하면 서버 문구를 보이고 모달은 열지 않는다", async () => {
    vi.mocked(api.issueSchoolAdmin).mockRejectedValue(
      new ApiError({
        status: 409,
        code: "CONFLICT",
        detail: "이미 쓰는 전화번호예요.",
      }),
    );
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    expect(await screen.findByText("이미 쓰는 전화번호예요.")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  test("발급 값이 틀리면 서버가 errors 에 담은 한 줄 문구를 그대로 보인다", async () => {
    const message =
      "기관, 이름, 전화번호, 직책, 이메일, 일반전화를 확인해 주세요.";
    vi.mocked(api.issueSchoolAdmin).mockRejectedValue(
      new ApiError({
        status: 400,
        code: "VALIDATION_FAILED",
        detail: "요청 값이 올바르지 않아요.",
        problem: {
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "요청 값이 올바르지 않아요.",
          code: "VALIDATION_FAILED",
          errors: [{ path: "email", message }],
        },
      }),
    );
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    expect(await screen.findByText(message)).toBeTruthy();
  });

  test("목록 조회가 실패하면 서버 문구를 알림으로 보인다", async () => {
    vi.mocked(api.fetchSchoolAdmins).mockRejectedValue(
      new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "이 메뉴를 볼 권한이 없어요.",
      }),
    );
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "이 메뉴를 볼 권한이 없어요.",
    );
  });

  test("발급 중에는 발급 버튼이 잠긴다", async () => {
    let finish: (value: { loginId: string }) => void = () => {};
    vi.mocked(api.issueSchoolAdmin).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderPanel();
    await screen.findByText("박관리");
    fill("이름", "김새로");
    fill("전화번호", "010-1111-2222");
    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    expect(
      await screen.findByRole("button", { name: "발급 중..." }),
    ).toBeDisabled();
    finish({ loginId: "NEWLOGIN2345AB" });
    await screen.findByRole("alertdialog");
  });

  test("이름이나 전화번호가 비면 서버를 부르지 않는다", async () => {
    renderPanel();
    await screen.findByText("박관리");

    fireEvent.click(screen.getByRole("button", { name: "발급" }));

    expect(screen.getByText("이름과 전화번호를 입력해 주세요.")).toBeTruthy();
    expect(api.issueSchoolAdmin).not.toHaveBeenCalled();
  });

  describe("복사 안내", () => {
    async function openIssuedDialog() {
      vi.mocked(api.issueSchoolAdmin).mockResolvedValue({
        loginId: "NEWLOGIN2345AB",
        tempPassword: "Tmp-pass-1",
      });
      render(
        withQuery(
          <>
            <SchoolAdminPanel tenantId="tenant-7" tenantName="한빛고" />
            <Toaster />
          </>,
        ),
      );
      await screen.findByText("박관리");
      fill("이름", "김새로");
      fill("전화번호", "010-1111-2222");
      fireEvent.click(screen.getByRole("button", { name: "발급" }));
      return await screen.findByRole("alertdialog");
    }

    function toastTitle() {
      return document.querySelector('[data-slot="toast-title"]');
    }

    test("복사하면 '복사했습니다' 토스트가 보이고 값은 토스트에 없다", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText },
      });
      const dialog = await openIssuedDialog();

      fireEvent.click(
        within(dialog).getAllByRole("button", {
          name: "복사",
        })[1] as HTMLElement,
      );

      await waitFor(() =>
        expect(toastTitle()).toHaveTextContent("복사했습니다"),
      );
      expect(writeText).toHaveBeenCalledWith("Tmp-pass-1");
      expect(
        document.querySelector('[data-slot="toast-viewport"]')?.textContent,
      ).not.toContain("Tmp-pass-1");
    });

    test("복사에 실패하면 실패 토스트가 보이고 로그에 값이 남지 않는다", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: vi
            .fn()
            .mockRejectedValue(new DOMException("denied", "NotAllowedError")),
        },
      });
      const dialog = await openIssuedDialog();

      fireEvent.click(
        within(dialog).getAllByRole("button", {
          name: "복사",
        })[1] as HTMLElement,
      );

      await waitFor(() =>
        expect(toastTitle()).toHaveTextContent("복사하지 못했습니다"),
      );
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("Tmp-pass-1");
    });
  });
});

describe("SchoolAdminPanel view 권한", () => {
  test("view 권한이면 목록은 보이고 발급 폼과 발급 버튼은 없다", async () => {
    canEdit = false;
    renderPanel();

    expect(await screen.findByText("박관리")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "발급" })).toBeNull();
    expect(screen.queryByLabelText("이름")).toBeNull();
  });

  test("edit 권한이면 발급 폼과 발급 버튼이 있다", async () => {
    renderPanel();

    expect(await screen.findByRole("button", { name: "발급" })).toBeTruthy();
    expect(screen.getByLabelText("이름")).toBeTruthy();
  });
});
