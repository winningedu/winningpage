import { Link } from "react-router";
import type { SubmitErrorView } from "@/components/inquiry/types";
import ServiceBlockedNotice from "@/components/service/ServiceBlockedNotice";
import { buttonVariants } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics";
import { isTenantBlock } from "@/lib/tenantBlock";

const PRICING = "/pricing?service=inquiry";
const BOX =
  "flex flex-col items-start gap-2 rounded-xl border border-line px-5 py-4";

// 제출 실패 안내. 이용 횟수 소진(No.20), 이용권 없음, 잠김(409), 그 밖의 오류를 한 자리에서 그린다.
export default function SubmitError({ error }: { error: SubmitErrorView }) {
  // 기관 기준의 거부는 구매 링크 대신 기관 사유를 보인다(결정 99).
  if (
    (error.kind === "quota" || error.kind === "entitlement") &&
    isTenantBlock(error.tenantReason)
  ) {
    return <ServiceBlockedNotice reason={error.tenantReason} />;
  }
  if (error.kind === "quota") {
    return (
      <section aria-labelledby="inquiry-submit-error" className={BOX}>
        <h2
          id="inquiry-submit-error"
          className="text-app-card-title font-bold text-ink-strong"
        >
          이용 횟수를 모두 썼어요
        </h2>
        <p className="text-app-label text-ink-sub">
          새 세션을 시작하려면 이용권이 더 필요해요.
        </p>
        <Link
          to={PRICING}
          onClick={() =>
            trackEvent("paywall_cta_click", {
              service: "inquiry",
              location: "usage_exhausted",
            })
          }
          className={`${buttonVariants({ variant: "outline", size: "lg" })} h-10 px-5 text-app-label`}
        >
          이용권 보기
        </Link>
      </section>
    );
  }
  if (error.kind === "entitlement") {
    return (
      <section aria-labelledby="inquiry-submit-error" className={BOX}>
        <h2
          id="inquiry-submit-error"
          className="text-app-card-title font-bold text-ink-strong"
        >
          이용권이 필요해요
        </h2>
        <Link
          to={PRICING}
          onClick={() =>
            trackEvent("paywall_cta_click", {
              service: "inquiry",
              location: "no_entitlement",
            })
          }
          className={`${buttonVariants({ variant: "outline", size: "lg" })} h-10 px-5 text-app-label`}
        >
          이용권 보기
        </Link>
      </section>
    );
  }
  return (
    <p
      role="alert"
      className="rounded-xl bg-surface-04 px-5 py-4 text-app-label text-ink"
    >
      {error.text}
    </p>
  );
}
