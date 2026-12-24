import { Navigate, Route, Routes } from "react-router";
import MentorApplicationDetail from "@/pages/admin/mentor/MentorApplicationDetail";
import MentorApplicationList from "@/pages/admin/mentor/MentorApplicationList";
import { MENTOR_APPLICATIONS_PATH } from "@/pages/admin/mentor/paths";
import type { MentorApplicationsAdminProps } from "@/pages/admin/mentor/types";

// 어드민 "멘토 신청 내역". 화면마다 주소가 있어 새로고침과 뒤로가기가 그대로 동작한다.
// 섹션 라우트가 mentorApplications/* 라 아래 Routes 가 나머지 경로를 맡는다.
export default function MentorApplicationsAdmin({
  config,
}: MentorApplicationsAdminProps) {
  return (
    <Routes>
      <Route index element={<MentorApplicationList config={config} />} />
      <Route path=":id" element={<MentorApplicationDetail config={config} />} />
      <Route
        path="*"
        element={<Navigate to={MENTOR_APPLICATIONS_PATH} replace />}
      />
    </Routes>
  );
}
