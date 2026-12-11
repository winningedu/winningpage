import { Navigate, Route, Routes } from "react-router";
import { QNA_POSTS_PATH } from "@/pages/admin/qna/paths";
import QnaPostDetail from "@/pages/admin/qna/QnaPostDetail";
import QnaPostList from "@/pages/admin/qna/QnaPostList";

// 어드민 "온라인문의 관리". 섹션 라우트가 qnaPosts/* 라 아래 Routes 가 나머지 경로를 맡는다.
export default function QnaPostsAdmin() {
  return (
    <Routes>
      <Route index element={<QnaPostList />} />
      <Route path=":id" element={<QnaPostDetail />} />
      <Route path="*" element={<Navigate to={QNA_POSTS_PATH} replace />} />
    </Routes>
  );
}
