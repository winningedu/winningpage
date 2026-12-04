import type { ReactNode } from "react";

// 상세 화면의 칸 묶음 하나(머리글 띠와 본문).
export default function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-6 bg-white shadow-sm">
      <div className="border-b border-border bg-muted px-5 py-3 text-sm font-semibold">
        {title}
      </div>
      {children}
    </div>
  );
}
