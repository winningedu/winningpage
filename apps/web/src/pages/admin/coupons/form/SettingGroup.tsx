import type { ReactNode } from "react";

// 등록 화면의 회색 설정 묶음(CPN-02#1).
export default function SettingGroup({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <section className="mb-4 rounded-lg bg-muted p-6">
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}
