import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
import { afterEach, expect, test } from "vitest";
import { useKeywordParam } from "@/pages/admin/shared/useKeywordParam";

afterEach(cleanup);

function Page() {
  const [keyword, setKeyword] = useKeywordParam();
  return (
    <>
      <input
        aria-label="검색"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
      />
      <Link to="/list">메뉴</Link>
    </>
  );
}

// 관리자 경로처럼 이동마다 비동기 미들웨어를 기다린다. 없으면 늦게 확정되는 주소가 재현되지 않는다.
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

async function renderList(entries: string[], middleware = delay) {
  const router = createMemoryRouter(
    [{ path: "/list", middleware: [middleware], Component: Page }],
    { initialEntries: entries },
  );
  render(<RouterProvider router={router} />);
  const input = await screen.findByLabelText<HTMLInputElement>("검색");
  return { router, input };
}

const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const query = (search: string) => new URLSearchParams(search).get("q");
const Q = encodeURIComponent("김태운");

test("입력한 직후 칸에 글자가 남고 주소가 따라온다. 다 지우면 q 가 사라진다", async () => {
  const { router, input } = await renderList(["/list"]);

  type(input, "ㄱ");
  expect(input.value).toBe("ㄱ");
  await waitFor(() => expect(query(router.state.location.search)).toBe("ㄱ"));

  type(input, "");
  expect(input.value).toBe("");
  await waitFor(() => expect(router.state.location.search).toBe(""));
});
