import type { ReactNode } from "react";
import { site } from "@/config/site";
import background from "@/premium/login-background.jpg";

interface Props {
  children?: ReactNode;
}

/** 프리미엄 로그인 랜딩. 사진을 화면 전체에 깔고 로그인 폼을 그 위에 둔다(COM-016). */
export default function LoginLayout({ children }: Props) {
  return (
    <main className="relative flex min-h-screen w-full flex-col items-center justify-end bg-[#140f0a] px-5 pt-[48vh] pb-6 md:items-end md:justify-center md:px-[6%] md:pt-6">
      <img
        data-testid="login-background"
        src={background}
        alt=""
        className="absolute inset-0 size-full object-cover object-top brightness-85"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(8,6,4,.08)_0%,rgba(8,6,4,.06)_55%,rgba(8,6,4,.6)_100%)]"
      />
      <div className="auth-step-enter relative flex w-full max-w-105 flex-col items-center gap-6 rounded-md border border-[#d9b572]/55 bg-white p-6">
        {children}
      </div>
      <p className="relative mt-6 break-keep text-center text-xs text-[#f3ead9]">
        프리미엄 회원 전용 서비스, 위닝에듀 프리미엄 컨설팅 회원에게 함께
        제공되는 {site.siteName} 서비스예요
      </p>
    </main>
  );
}
