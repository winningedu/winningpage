import { Navigate, Route, Routes } from "react-router";
import DesignationCreate from "@/pages/admin/premium-designations/DesignationCreate";
import DesignationDetail from "@/pages/admin/premium-designations/DesignationDetail";
import DesignationList from "@/pages/admin/premium-designations/DesignationList";
import { PREMIUM_DESIGNATIONS_PATH } from "@/pages/admin/premium-designations/paths";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

// 어드민 "프리미엄 회원 지정". 섹션 라우트가 premiumDesignations/* 라 아래 Routes 가 나머지 경로를 맡는다.
export default function PremiumDesignationsAdmin() {
  const canEdit = useCanEditSection();
  return (
    <Routes>
      <Route index element={<DesignationList />} />
      <Route
        path="new"
        element={
          canEdit ? (
            <DesignationCreate />
          ) : (
            <Navigate to={PREMIUM_DESIGNATIONS_PATH} replace />
          )
        }
      />
      <Route path=":id" element={<DesignationDetail />} />
      <Route
        path="*"
        element={<Navigate to={PREMIUM_DESIGNATIONS_PATH} replace />}
      />
    </Routes>
  );
}
