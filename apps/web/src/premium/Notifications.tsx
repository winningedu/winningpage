// 알림함(NOTI-007). 받은 알림만 최신순으로 본다. 읽음, 삭제, 설정은 없다.

import { formatDateTime } from "@winning/core/time/format.js";
import {
  DEFAULT_PAGE_SIZE,
  parsePage,
} from "@winning/shared/common/pagination.js";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import Pager from "@/components/Pager";
import { errorText } from "@/components/premium-materials/errorText";
import { useAuth } from "@/context/AuthProvider";
import { usePremiumNotifications } from "@/premium/api";
import LoginRedirect from "@/premium/LoginRedirect";

const TITLES: Record<string, string> = {
  "N-01": "프리미엄 회원 지정",
  "N-03": "이용 종료 예정",
  "N-04": "학교 안내문 등록",
  "N-06": "리포트 자료 등록",
  "N-07": "상담 요청",
  "N-13": "담당 컨설턴트 변경",
};

export default function Notifications() {
  const { session, isReady } = useAuth();
  const [params, setParams] = useSearchParams();
  const page = parsePage(params.get("page"));
  const { data, error, isPlaceholderData } = usePremiumNotifications(
    session?.user.id,
    page,
  );
  // 앞 쪽의 자리 값으로는 판정하지 않는다.
  const beyondRange =
    !isPlaceholderData && data?.items.length === 0 && data.total > 0;

  useEffect(() => {
    if (beyondRange && page > 1) setParams({}, { replace: true });
  }, [beyondRange, page, setParams]);

  if (isReady && !session) return <LoginRedirect />;

  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-180 space-y-4 px-5 py-10">
        <Link to="/" className="text-sm font-medium text-[#0f1e4a] underline">
          메뉴로
        </Link>
        <h1 className="text-xl font-bold text-[#0f1e4a]">알림함</h1>
        {/* 다시 읽기가 실패해도 받은 알림은 두고 알리기만 한다. */}
        {error && (
          <p role="alert">{errorText(error, "알림을 불러오지 못했어요.")}</p>
        )}
        {!data ? (
          !error && <p>불러오는 중이에요</p>
        ) : (
          <>
            <p className="text-sm text-[#4b5565]">받은 알림 {data.total}건</p>
            {data.total === 0 && <p>받은 알림이 없어요</p>}
            <ul
              className={`space-y-3 ${isPlaceholderData ? "opacity-60" : ""}`}
            >
              {data.items.map((item) => (
                <li
                  key={item.id}
                  className="space-y-1 rounded-[1.25rem] bg-white p-5 shadow-sm"
                >
                  <p className="font-bold text-[#0f1e4a]">
                    {TITLES[item.notificationId]}
                  </p>
                  <p className="text-sm text-[#4b5565]">{item.content}</p>
                  <p className="text-xs text-[#4b5565]">
                    {formatDateTime(item.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
            <Pager
              page={page}
              totalPages={Math.ceil(data.total / DEFAULT_PAGE_SIZE)}
              onPageChange={(next) =>
                setParams(next === 1 ? {} : { page: String(next) })
              }
            />
          </>
        )}
      </div>
    </main>
  );
}
