// MY서비스의 목표관리 "보기". 저장된 리포트가 없어 학생의 성장 리포트 화면을 서비스 옆 메뉴 없이 연다.

import { Link } from "react-router";
import GrowthReport from "@/pages/goal/GrowthReport";

export default function GoalReport() {
  return (
    <main className="min-h-screen bg-background pt-16">
      <div className="mx-auto w-full max-w-goal-content px-4 pt-6 md:px-12">
        <Link
          to="/premium/my"
          className="text-sm font-semibold text-[#0f1e4a] underline"
        >
          MY서비스로
        </Link>
      </div>
      <div className="mx-auto w-full max-w-goal-content">
        <GrowthReport />
      </div>
    </main>
  );
}
