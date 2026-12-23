import { SERVICE_COUPON_PROGRAMS } from "@winning/shared/coupon/service.js";
import type { MyServiceCoupon } from "@winning/shared/mypage/service-coupons.js";
import { useState } from "react";
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import {
  useClaimServiceCoupon,
  useMyChildren,
  useServiceCoupons,
} from "@/lib/mypage/hooks";

// 위닝 마이페이지 "쿠폰" 탭(CPN-02#4). 서비스 제공 쿠폰을 받기 버튼이나 코드로 받는다.
// 할인 쿠폰은 여기 두지 않고 결제 화면에 보인다. 스쿨멘토에는 이 탭이 없다(MyPage.tsx).

interface CouponsTabProps {
  isParent: boolean;
}

const RESULT_TEXT = {
  claimed: "쿠폰을 받았어요.",
  already_claimed: "이미 받은 쿠폰이에요.",
};

function benefitText(coupon: MyServiceCoupon) {
  const label =
    SERVICE_COUPON_PROGRAMS.find((p) => p.key === coupon.service_program_key)
      ?.label ?? coupon.service_program_key;
  const sessions =
    coupon.service_sessions === null ? "" : ` ${coupon.service_sessions}회`;
  const period =
    coupon.service_months === null
      ? "제한 없음"
      : `받은 날부터 ${coupon.service_months}개월`;
  return `${label}${sessions}, ${period}`;
}

/** 쿠폰마다 한 줄. 고른 학생의 줄이 있으면 그 줄이다(받음 여부가 학생마다 다르다). */
function rowsForStudent(items: MyServiceCoupon[], studentId: string) {
  const byCoupon = new Map<string, MyServiceCoupon>();
  for (const item of items) {
    if (!byCoupon.has(item.coupon_id) || item.student_id === studentId) {
      byCoupon.set(item.coupon_id, item);
    }
  }
  return [...byCoupon.values()];
}

export default function CouponsTab({ isParent }: CouponsTabProps) {
  const { userId } = useAuth();
  const coupons = useServiceCoupons();
  const childrenQuery = useMyChildren(isParent);
  const claim = useClaimServiceCoupon();
  const [chosenChild, setChosenChild] = useState("");
  const [code, setCode] = useState("");

  const children = childrenQuery.data?.items.filter(
    (row) => row.link_status === "approved",
  );
  // 자녀가 하나면 미리 골라 둔다.
  const onlyChild =
    children?.length === 1 ? children[0]?.student_profile_id : undefined;
  const studentId = isParent ? chosenChild || onlyChild || "" : (userId ?? "");

  const submit = (target: { coupon_id: string } | { code: string }) =>
    claim.mutate(
      { student_id: studentId, ...target },
      { onSuccess: () => setCode("") },
    );

  if (coupons.isPending || (isParent && childrenQuery.isPending)) {
    return <p className="text-[0.875rem] text-ink-sub">쿠폰 불러오는 중...</p>;
  }
  if (coupons.isError || (isParent && childrenQuery.isError)) {
    return (
      <p className="text-[0.875rem] text-error">쿠폰을 불러오지 못했어요.</p>
    );
  }

  const items = rowsForStudent(coupons.data.items, studentId);
  const busy = claim.isPending;

  return (
    <section>
      <h2 className="text-[1.5rem] font-semibold leading-[1.3] tracking-[-0.03rem] text-ink">
        쿠폰
      </h2>
      <p className="mt-3 text-[0.875rem] text-ink-sub">
        할인 쿠폰은 결제 화면에서 보여요
      </p>

      {isParent && children?.length === 0 && (
        <p className="mt-6 text-[0.875rem] text-ink">
          연결된 자녀가 있어야 받을 수 있어요
        </p>
      )}
      {isParent && children && children.length > 0 && (
        <label className="mt-6 flex items-center gap-3 text-[0.875rem] text-ink">
          받을 자녀
          <select
            value={studentId}
            onChange={(e) => {
              setChosenChild(e.target.value);
              claim.reset();
            }}
            className="rounded-lg border border-line px-3 py-2"
          >
            <option value="" disabled>
              자녀를 골라 주세요
            </option>
            {children.map((row) => (
              <option
                key={row.student_profile_id}
                value={row.student_profile_id}
              >
                {row.student_name}
              </option>
            ))}
          </select>
        </label>
      )}

      <form
        className="mt-6 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit({ code: code.trim() });
        }}
      >
        <input
          aria-label="쿠폰 코드"
          placeholder="쿠폰 코드 입력"
          value={code}
          maxLength={64}
          onChange={(e) => setCode(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-lg border border-line px-3 text-[0.875rem]"
        />
        <button
          type="submit"
          disabled={busy || !studentId || !code.trim()}
          className="h-10 rounded-lg border border-line px-5 text-[0.875rem] font-semibold text-ink disabled:opacity-40"
        >
          코드 받기
        </button>
      </form>

      {claim.isSuccess && (
        <p className="mt-3 text-[0.875rem] text-primary">
          {RESULT_TEXT[claim.data.status]}
        </p>
      )}
      {claim.isError && (
        <p className="mt-3 text-[0.875rem] text-error">
          {claim.error instanceof ApiError
            ? claim.error.detail
            : "쿠폰을 받지 못했어요. 잠시 후 다시 시도해 주세요."}
        </p>
      )}

      {items.length === 0 ? (
        <p className="mt-10 text-[0.875rem] text-ink-sub">
          받을 수 있는 쿠폰이 없어요.
        </p>
      ) : (
        <ul className="mt-10 grid gap-4">
          {items.map((coupon) => {
            const claimed = coupon.claimed && coupon.student_id === studentId;
            return (
              <li
                key={coupon.coupon_id}
                className="flex items-center justify-between gap-4 rounded-2xl border border-line p-5"
              >
                <div className="min-w-0">
                  <p className="break-keep text-[1rem] font-semibold text-ink">
                    {coupon.title}
                  </p>
                  <p className="mt-2 text-[0.875rem] text-ink-sub">
                    {benefitText(coupon)}
                  </p>
                  {coupon.valid_until && (
                    <p className="mt-1 text-[0.8125rem] text-ink-sub">
                      {coupon.valid_until}까지 받을 수 있어요
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy || claimed || !studentId}
                  onClick={() => submit({ coupon_id: coupon.coupon_id })}
                  className="h-10 shrink-0 rounded-lg bg-primary px-5 text-[0.875rem] font-semibold text-white disabled:opacity-40"
                >
                  {claimed ? "받음" : "받기"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
