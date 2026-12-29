import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const A1 = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  put: vi.fn(),
  createResult: null as unknown,
  author: null as unknown,
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get, post: mocks.post, delete: mocks.delete },
}));
vi.mock("@/lib/storage/signedUpload", () => ({ putSignedUpload: mocks.put }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "u1", isReady: true }),
}));

import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import QnaWrite from "@/pages/qna/QnaWrite";

const FAQS = ["질문 하나", "질문 둘", "질문 셋", "질문 넷"].map(
  (question, index) => ({
    id: String(index),
    question,
    answer: `${question} 답`,
    category: "",
    content_json: null,
    created_at: null,
    is_active: true,
    sort_order: index,
    updated_at: null,
  }),
);

const AUTHOR = { name: "김민준", org: "위닝고등학교" };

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

function renderWrite() {
  render(
    <QueryTestProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={["/online-inquiry/write"]}>
          <Routes>
            <Route path="/online-inquiry/write" element={<QnaWrite />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryTestProvider>,
  );
}

async function fillUsage() {
  fireEvent.click(await screen.findByRole("radio", { name: "이용 문의" }));
  fireEvent.change(screen.getByLabelText("제목 (필수)"), {
    target: { value: "영수증 재발급" },
  });
  fireEvent.change(screen.getByLabelText("내용 (필수)"), {
    target: { value: "다시 받고 싶어요." },
  });
}

beforeEach(() => {
  sessionStorage.clear();
  for (const fn of [mocks.get, mocks.post, mocks.delete, mocks.put])
    fn.mockReset();
  mocks.createResult = { id: "p1" };
  mocks.author = AUTHOR;
  mocks.get.mockImplementation((path: string) => {
    if (path === "site/faqs") return respond({ items: FAQS });
    if (path === "qna/posts/author") return respond(mocks.author);
    throw new Error(`unexpected GET ${path}`);
  });
  mocks.post.mockImplementation((path: string) => {
    if (path === "qna/posts") return respond(mocks.createResult);
    if (path === "qna/upload-url")
      return respond({
        attachmentId: A1,
        path: "x.png",
        token: "t",
        signedUrl: "https://upload.test/x",
      });
    throw new Error(`unexpected POST ${path}`);
  });
  mocks.delete.mockResolvedValue(new Response(null, { status: 204 }));
  mocks.put.mockResolvedValue(undefined);
});

describe("QnaWrite 안내와 입력 칸", () => {
  test("FAQ 앞 3개, 찾지 못하셨나요, 운영시간, 개인정보 안내를 보인다", async () => {
    renderWrite();

    expect(await screen.findByText("질문 하나")).toBeInTheDocument();
    expect(screen.getByText("질문 셋")).toBeInTheDocument();
    expect(screen.queryByText("질문 넷")).toBeNull();
    expect(screen.getByText(/찾지 못하셨나요\?/)).toBeInTheDocument();
    expect(
      screen.getByText(/평일 10:00~19:00 \(주말, 공휴일 제외\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "이름, 연락처, 주민등록번호 같은 개인정보는 적지 마세요. 공개 글은 누구나 볼 수 있어요.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "문의를 처리하려고 작성자 이름, 소속, 문의 내용을 이용해요. 문의는 3년 보관한 뒤 파기해요. 자세한 내용은 개인정보처리방침에서 확인할 수 있어요.",
      ),
    ).toBeInTheDocument();
  });

  test("작성자 칸은 읽기 전용 이름 (소속)이고 소속은 기관, 없으면 학교다", async () => {
    renderWrite();

    expect(
      await screen.findByDisplayValue("김민준 (위닝고등학교)"),
    ).toHaveAttribute("readonly");
  });

  test("작성자 칸은 서버가 저장할 때 쓰는 소속을 따른다(기본 소속 회원은 학교)", async () => {
    mocks.author = { name: "김민준", org: "옛학교" };
    renderWrite();

    expect(await screen.findByDisplayValue("김민준 (옛학교)")).toHaveAttribute(
      "readonly",
    );
    expect(mocks.get).not.toHaveBeenCalledWith(
      "mypage/tenant",
      expect.anything(),
    );
  });

  test("소속이 없으면 이름만 보인다", async () => {
    mocks.author = { name: "김민준", org: null };
    renderWrite();

    expect(await screen.findByDisplayValue("김민준")).toHaveAttribute(
      "readonly",
    );
  });

  test("비밀글은 켜진 채로 시작하고 글자 수를 센다", async () => {
    renderWrite();

    expect(
      await screen.findByRole("checkbox", { name: /비밀글로 쓰기/ }),
    ).toBeChecked();
    fireEvent.change(screen.getByLabelText("내용 (필수)"), {
      target: { value: "안녕하세요" },
    });
    expect(screen.getByText("5 / 3000")).toBeInTheDocument();
  });

  test("비밀글 칸 아래에 제목은 모두에게 보인다는 안내를 보인다", async () => {
    renderWrite();

    expect(
      await screen.findByText(
        "비밀글도 제목은 모두에게 보여요. 제목에 개인정보를 적지 마세요.",
      ),
    ).toBeInTheDocument();
  });

  test("도입 문의를 고르면 기관 칸이 나오고 담당자 이름은 계정 이름으로 채운다", async () => {
    renderWrite();

    fireEvent.click(await screen.findByRole("radio", { name: "도입 문의" }));

    expect(screen.getByLabelText("기관(학교)명 (필수)")).toBeInTheDocument();
    expect(screen.getByLabelText("기관 유형 (필수)")).toBeInTheDocument();
    expect(screen.getByLabelText("담당자 이름 (필수)")).toHaveValue("김민준");
    expect(screen.getByLabelText("예상 이용 인원 (필수)")).toHaveAttribute(
      "inputmode",
      "numeric",
    );
  });
});

describe("QnaWrite 등록", () => {
  test("빈 칸이면 칸마다 오류를 보이고 보내지 않는다", async () => {
    renderWrite();
    await screen.findByText("질문 하나");

    fireEvent.click(screen.getByRole("button", { name: "문의 등록" }));

    expect(
      await screen.findByText("문의 유형을 골라 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("제목 (필수)")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });

  test("등록하면 계약 모양으로 보내고 목록으로 가서 토스트를 보인다", async () => {
    renderWrite();
    await fillUsage();

    fireEvent.click(screen.getByRole("button", { name: "문의 등록" }));

    expect(
      await screen.findByText("현재 주소 /online-inquiry"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "문의가 등록됐어요. 답변이 등록되면 알림톡으로 알려 드려요.",
      ),
    ).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("qna/posts", {
      json: {
        kind: "usage",
        title: "영수증 재발급",
        body: "다시 받고 싶어요.",
        isSecret: true,
        intro: null,
        attachmentIds: [],
      },
    });
  });

  test("서버 오류 코드는 안내 문구로 보인다", async () => {
    mocks.createResult = new ApiError({
      status: 429,
      code: "qna_post_rate_limited",
      detail: "x",
    });
    renderWrite();
    await fillUsage();

    fireEvent.click(screen.getByRole("button", { name: "문의 등록" }));

    expect(
      await screen.findByText(
        "1시간에 5개까지 남길 수 있어요. 잠시 뒤 다시 남겨 주세요.",
      ),
    ).toBeInTheDocument();
  });

  test("로그인이 만료돼 401 이면 입력을 저장하고 로그인으로 보낸다. 돌아오면 되살린다", async () => {
    mocks.createResult = new ApiError({
      status: 401,
      code: "unauthenticated",
      detail: "x",
    });
    renderWrite();
    await fillUsage();

    fireEvent.click(screen.getByRole("button", { name: "문의 등록" }));

    expect(
      await screen.findByText(
        "현재 주소 /login?redirect=%2Fonline-inquiry%2Fwrite",
      ),
    ).toBeInTheDocument();

    document.body.innerHTML = "";
    renderWrite();
    expect(
      await screen.findByDisplayValue("영수증 재발급"),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "이용 문의" })).toBeChecked();
  });
});

describe("QnaWrite 첨부", () => {
  test("형식이 빈 파일은 확장자로 형식을 채워 신고하고 같은 형식으로 올린다", async () => {
    renderWrite();
    const input = await screen.findByLabelText("첨부 파일 (선택)");

    fireEvent.change(input, {
      target: { files: [new File(["png"], "캡처.png", { type: "" })] },
    });

    expect(await screen.findByText("캡처.png")).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("qna/upload-url", {
      json: { fileName: "캡처.png", mimeType: "image/png", byteSize: 3 },
    });
    const [url, uploaded, options] = mocks.put.mock.calls[0] ?? [];
    expect(url).toBe("https://upload.test/x");
    expect((uploaded as File).name).toBe("캡처.png");
    expect(options).toEqual({ cacheControl: "60", contentType: "image/png" });
  });

  test("허용하지 않는 형식은 올리지 않고 안내한다", async () => {
    renderWrite();
    const input = await screen.findByLabelText("첨부 파일 (선택)");

    fireEvent.change(input, {
      target: { files: [new File(["gif"], "움짤.gif", { type: "image/gif" })] },
    });

    expect(
      await screen.findByText("jpg, png, pdf 파일만 올릴 수 있어요."),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  test("생활기록부 이름의 파일은 올리지 않고 안내한다", async () => {
    renderWrite();
    const input = await screen.findByLabelText("첨부 파일 (선택)");
    expect(input).toHaveAccessibleDescription(
      /생활기록부 원문은 받지 않아요\./,
    );

    fireEvent.change(input, {
      target: {
        files: [new File(["png"], "생활 기록부.png", { type: "image/png" })],
      },
    });

    expect(
      await screen.findByText(STUDENT_RECORD_NAME_MESSAGE),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  test("6번째 파일은 올리지 않는다", async () => {
    renderWrite();
    const input = await screen.findByLabelText("첨부 파일 (선택)");
    let n = 0;
    mocks.post.mockImplementation(() =>
      respond({
        attachmentId: `6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4${n++}`,
        path: "x",
        token: "t",
        signedUrl: "https://upload.test/x",
      }),
    );

    fireEvent.change(input, {
      target: {
        files: Array.from(
          { length: 6 },
          (_, i) => new File(["x"], `f${i}.png`, { type: "image/png" }),
        ),
      },
    });

    expect(await screen.findByText("f4.png")).toBeInTheDocument();
    expect(screen.queryByText("f5.png")).toBeNull();
    expect(
      screen.getByText("첨부 파일은 5개까지, 합계 30MB까지 올릴 수 있어요."),
    ).toBeInTheDocument();
    expect(mocks.put).toHaveBeenCalledTimes(5);
  });

  test("올린 첨부를 빼면 버리고, 등록에는 남은 첨부만 보낸다", async () => {
    renderWrite();
    await fillUsage();
    fireEvent.change(screen.getByLabelText("첨부 파일 (선택)"), {
      target: { files: [new File(["png"], "캡처.png", { type: "image/png" })] },
    });
    const item = (await screen.findByText("캡처.png")).closest(
      "li",
    ) as HTMLElement;

    fireEvent.click(
      within(item).getByRole("button", { name: "캡처.png 빼기" }),
    );

    await vi.waitFor(() =>
      expect(mocks.delete).toHaveBeenCalledWith(`qna/uploads/${A1}`),
    );
    expect(screen.queryByText("캡처.png")).toBeNull();
  });

  test("서버가 내용을 거절한 첨부는 DELETE 없이 목록에서 빼고 안내는 남긴다", async () => {
    mocks.createResult = new ApiError({
      status: 400,
      code: "qna_file_content",
      detail: "x",
      problem: {
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "x",
        code: "qna_file_content",
        attachmentId: A1,
      },
    });
    renderWrite();
    await fillUsage();
    fireEvent.change(screen.getByLabelText("첨부 파일 (선택)"), {
      target: { files: [new File(["png"], "캡처.png", { type: "image/png" })] },
    });
    await screen.findByText("캡처.png");

    fireEvent.click(screen.getByRole("button", { name: "문의 등록" }));

    expect(
      await screen.findByText(
        "파일 내용이 jpg, png, pdf 형식이 아니에요. 다른 파일을 올려 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("캡처.png")).toBeNull();
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  test("빼려는 첨부를 서버가 이미 없다(404)고 해도 조용히 목록에서 뺀다", async () => {
    mocks.delete.mockRejectedValue(
      new ApiError({ status: 404, code: "not_found", detail: "x" }),
    );
    renderWrite();
    fireEvent.change(await screen.findByLabelText("첨부 파일 (선택)"), {
      target: { files: [new File(["png"], "캡처.png", { type: "image/png" })] },
    });
    const item = (await screen.findByText("캡처.png")).closest(
      "li",
    ) as HTMLElement;

    fireEvent.click(
      within(item).getByRole("button", { name: "캡처.png 빼기" }),
    );

    await vi.waitFor(() => expect(mocks.delete).toHaveBeenCalled());
    expect(screen.queryByText("캡처.png")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("취소하면 아직 글에 붙지 않은 첨부를 버리고 목록으로 간다", async () => {
    renderWrite();
    fireEvent.change(await screen.findByLabelText("첨부 파일 (선택)"), {
      target: { files: [new File(["png"], "캡처.png", { type: "image/png" })] },
    });
    await screen.findByText("캡처.png");

    fireEvent.click(screen.getByRole("button", { name: "취소" }));

    expect(
      await screen.findByText("현재 주소 /online-inquiry"),
    ).toBeInTheDocument();
    expect(mocks.delete).toHaveBeenCalledWith(`qna/uploads/${A1}`);
  });

  test("등록하면 올린 첨부 id 를 같이 보낸다", async () => {
    renderWrite();
    await fillUsage();
    fireEvent.change(screen.getByLabelText("첨부 파일 (선택)"), {
      target: { files: [new File(["png"], "캡처.png", { type: "image/png" })] },
    });
    await screen.findByText("캡처.png");

    fireEvent.click(screen.getByRole("button", { name: "문의 등록" }));

    await vi.waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("qna/posts", {
        json: expect.objectContaining({ attachmentIds: [A1] }),
      }),
    );
  });
});
