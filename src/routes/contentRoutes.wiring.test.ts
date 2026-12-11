// 온라인문의 게시판 하위 주소도 카카오 채널 게이트 안에 있고, 출시 스위치(qna_board_enabled)가 켜졌을 때만 열린다.
// 글쓰기와 수정은 로그인이 필요하다.
import { describe, expect, it } from "vitest";
import {
  requireAuthMiddleware,
  requireOnlineInquiryAvailableMiddleware,
  requireQnaBoardEnabledMiddleware,
} from "@/lib/routeMiddleware";
import contentRoutes from "@/routes/contentRoutes";

function middlewareOf(path: string) {
  return contentRoutes.find((route) => route.path === path)?.middleware;
}

describe("온라인문의 게시판 라우트 게이트 배선", () => {
  it("/online-inquiry 목록은 카카오 채널 게이트만 건다(스위치는 화면이 읽는다)", () => {
    expect(middlewareOf("/online-inquiry")).toEqual([
      requireOnlineInquiryAvailableMiddleware,
    ]);
  });

  it("글 보기는 카카오 채널 게이트와 스위치를 건다", () => {
    expect(middlewareOf("/online-inquiry/:id")).toEqual([
      requireOnlineInquiryAvailableMiddleware,
      requireQnaBoardEnabledMiddleware,
    ]);
  });

  it.each(["/online-inquiry/write", "/online-inquiry/:id/edit"])(
    "%s 는 카카오 채널 게이트, 스위치, 로그인을 건다",
    (path) => {
      expect(middlewareOf(path)).toEqual([
        requireOnlineInquiryAvailableMiddleware,
        requireQnaBoardEnabledMiddleware,
        requireAuthMiddleware,
      ]);
    },
  );

  it("글쓰기 주소가 글 보기(:id)보다 먼저 있다", () => {
    const paths = contentRoutes.map((route) => route.path);
    expect(paths.indexOf("/online-inquiry/write")).toBeLessThan(
      paths.indexOf("/online-inquiry/:id"),
    );
  });
});
