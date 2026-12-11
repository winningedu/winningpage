import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const A1 = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const A2 = "7a2e3d4c-5b6f-4071-9b8c-0d1e2f3a4b5c";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  upload: vi.fn(),
  put: vi.fn(),
  post: null as unknown,
  patchResult: null as unknown,
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: mocks.get,
    patch: mocks.patch,
    post: mocks.upload,
    delete: mocks.delete,
  },
}));
vi.mock("@/lib/storage/signedUpload", () => ({ putSignedUpload: mocks.put }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "u1", isReady: true }),
}));

import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import QnaEdit from "@/pages/qna/QnaEdit";

const MY_POST = {
  id: "p7",
  number: 7,
  kind: "usage",
  title: "영수증 재발급",
  body: "다시 받고 싶어요.",
  isSecret: false,
  authorName: "김민준",
  status: "waiting",
  createdAt: "2026-11-29T03:00:00.000Z",
  isMine: true,
  answer: null,
  attachments: [
    { id: A1, originalName: "결제내역.png", mime: "image/png", byteSize: 1200 },
  ],
  own: { authorOrg: "위닝학원", intro: null, redacted: false },
};

function respond(value: unknown) {
  return {
    json: async () => {
      if (value instanceof Error) throw value;
      return value;
    },
  };
}

function LocationProbe() {
  const location = useLocation();
  return <p>{`현재 주소 ${location.pathname}${location.search}`}</p>;
}

function renderEdit() {
  render(
    <QueryTestProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={["/online-inquiry/p7/edit"]}>
          <Routes>
            <Route path="/online-inquiry/:id/edit" element={<QnaEdit />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryTestProvider>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  mocks.get.mockReset();
  mocks.patch.mockReset();
  mocks.delete.mockReset();
  mocks.upload.mockReset();
  mocks.put.mockReset();
  mocks.upload.mockImplementation(() =>
    respond({
      attachmentId: A2,
      path: "x.png",
      token: "t",
      signedUrl: "https://upload.test/x",
    }),
  );
  mocks.put.mockResolvedValue(undefined);
  mocks.post = MY_POST;
  mocks.patchResult = { id: "p7" };
  mocks.get.mockImplementation((path: string) => {
    if (path === "site/faqs") return respond({ items: [] });
    if (path === "qna/posts/p7") return respond(mocks.post);
    throw new Error(`unexpected GET ${path}`);
  });
  mocks.patch.mockImplementation(() => respond(mocks.patchResult));
});

describe("QnaEdit", () => {
  test("수정 화면에도 제목은 모두에게 보인다는 안내를 보인다", async () => {
    renderEdit();

    expect(
      await screen.findByText(
        "비밀글도 제목은 모두에게 보여요. 제목에 개인정보를 적지 마세요.",
      ),
    ).toBeInTheDocument();
  });

  test("본인 글 값을 채우고 유형은 바꿀 수 없으며 작성자는 이름 (작성 때 소속)이다", async () => {
    renderEdit();

    expect(
      await screen.findByDisplayValue("영수증 재발급"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("내용 (필수)")).toHaveValue(
      "다시 받고 싶어요.",
    );
    expect(
      screen.getByRole("checkbox", { name: /비밀글로 쓰기/ }),
    ).not.toBeChecked();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("이용 문의")).toBeInTheDocument();
    expect(screen.getByDisplayValue("김민준 (위닝학원)")).toBeInTheDocument();
    expect(screen.getByText("결제내역.png")).toBeInTheDocument();
  });

  test("서버가 내용을 거절한 새 첨부는 DELETE 없이 목록에서 빼고 안내는 남긴다", async () => {
    mocks.patchResult = new ApiError({
      status: 400,
      code: "qna_file_content",
      detail: "x",
      problem: {
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "x",
        code: "qna_file_content",
        attachmentId: A2,
      },
    });
    renderEdit();
    fireEvent.change(await screen.findByLabelText("첨부 파일 (선택)"), {
      target: { files: [new File(["png"], "캡처.png", { type: "image/png" })] },
    });
    await screen.findByText("캡처.png");

    fireEvent.click(screen.getByRole("button", { name: "수정 완료" }));

    expect(
      await screen.findByText(
        "파일 내용이 jpg, png, pdf 형식이 아니에요. 다른 파일을 올려 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("캡처.png")).toBeNull();
    expect(screen.getByText("결제내역.png")).toBeInTheDocument();
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  test("이미 붙은 첨부를 빼면 버리지 않고, 남길 첨부 목록으로 고친 뒤 글 보기로 간다", async () => {
    renderEdit();
    const item = (await screen.findByText("결제내역.png")).closest(
      "li",
    ) as HTMLElement;

    fireEvent.click(
      within(item).getByRole("button", { name: "결제내역.png 빼기" }),
    );
    fireEvent.change(screen.getByLabelText("제목 (필수)"), {
      target: { value: "영수증 재발급 부탁드려요" },
    });
    fireEvent.click(screen.getByRole("button", { name: "수정 완료" }));

    expect(
      await screen.findByText("현재 주소 /online-inquiry/p7"),
    ).toBeInTheDocument();
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(mocks.patch).toHaveBeenCalledWith("qna/posts/p7", {
      json: {
        title: "영수증 재발급 부탁드려요",
        body: "다시 받고 싶어요.",
        isSecret: false,
        intro: null,
        attachmentIds: [],
      },
    });
  });

  test("도입 문의는 기관 칸을 채워 보인다", async () => {
    mocks.post = {
      ...MY_POST,
      kind: "intro",
      status: "received",
      own: {
        authorOrg: null,
        intro: {
          orgName: "위닝고",
          orgType: "school",
          contactName: "김담당",
          expectedUsers: 120,
        },
        redacted: false,
      },
    };
    renderEdit();

    expect(await screen.findByLabelText("기관(학교)명 (필수)")).toHaveValue(
      "위닝고",
    );
    expect(screen.getByLabelText("예상 이용 인원 (필수)")).toHaveValue("120");
    expect(screen.getByDisplayValue("김민준")).toBeInTheDocument();
  });

  test.each([
    [
      "답변이 있는 글",
      {
        status: "answered",
        answer: { body: "답", answeredAt: "2026-11-30T05:00:00.000Z" },
      },
      "답변이 등록된 글은 수정하거나 삭제할 수 없어요. 더 궁금한 점은 새 글로 남겨 주세요.",
    ],
    [
      "가린 글",
      { own: { authorOrg: null, intro: null, redacted: true } },
      "관리자가 개인정보를 가린 글은 수정할 수 없어요.",
    ],
    ["남의 글", { isMine: false, own: null }, "글을 찾을 수 없어요."],
  ])("%s 은 입력 칸 없이 안내만 보인다", async (_, patch, text) => {
    mocks.post = { ...MY_POST, ...patch };
    renderEdit();

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByLabelText("제목 (필수)")).toBeNull();
  });

  test("서버가 409 로 막으면 안내 문구를 보인다", async () => {
    mocks.patchResult = new ApiError({
      status: 409,
      code: "qna_post_redacted",
      detail: "x",
    });
    renderEdit();
    await screen.findByDisplayValue("영수증 재발급");

    fireEvent.click(screen.getByRole("button", { name: "수정 완료" }));

    expect(
      await screen.findByText(
        "관리자가 개인정보를 가린 글은 수정할 수 없어요.",
      ),
    ).toBeInTheDocument();
  });

  test("401 이면 입력을 저장하고 로그인으로 보낸다", async () => {
    mocks.patchResult = new ApiError({
      status: 401,
      code: "unauthenticated",
      detail: "x",
    });
    renderEdit();
    await screen.findByDisplayValue("영수증 재발급");
    fireEvent.change(screen.getByLabelText("제목 (필수)"), {
      target: { value: "고친 제목" },
    });

    fireEvent.click(screen.getByRole("button", { name: "수정 완료" }));

    expect(
      await screen.findByText(
        "현재 주소 /login?redirect=%2Fonline-inquiry%2Fp7%2Fedit",
      ),
    ).toBeInTheDocument();
    document.body.innerHTML = "";
    renderEdit();
    expect(await screen.findByDisplayValue("고친 제목")).toBeInTheDocument();
  });

  test("취소하면 글 보기로 돌아간다", async () => {
    renderEdit();
    await screen.findByDisplayValue("영수증 재발급");

    fireEvent.click(screen.getByRole("button", { name: "취소" }));

    expect(
      await screen.findByText("현재 주소 /online-inquiry/p7"),
    ).toBeInTheDocument();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});
