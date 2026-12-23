import { useState } from "react";
import FaqAccordionRow from "@/components/faq/FaqAccordionRow";
import { useFaqs } from "@/lib/site/hooks";

// 글쓰기 전 안내(결정 12, 22): 관리자 FAQ 순서 앞 3개, "찾지 못하셨나요?", 운영시간.
// 답변 기한은 위닝 회신 1번이 빈칸이라 쓰지 않는다.

const FAQ_COUNT = 3;

export default function FaqPreview() {
  const faqsQuery = useFaqs();
  const [openId, setOpenId] = useState<string | null>(null);
  const faqs = faqsQuery.data?.items.slice(0, FAQ_COUNT) ?? [];

  return (
    <section
      aria-labelledby="qna-faq-title"
      className="rounded-2xl bg-gray-50 p-5"
    >
      <h2 id="qna-faq-title" className="text-base font-bold">
        자주 묻는 질문을 먼저 확인해 보세요
      </h2>
      {faqs.length > 0 ? (
        <div className="mt-3">
          {faqs.map((faq) => (
            <FaqAccordionRow
              key={faq.id}
              faq={faq}
              isOpen={openId === faq.id}
              onToggle={() => setOpenId(openId === faq.id ? null : faq.id)}
            />
          ))}
        </div>
      ) : null}
      <p className="mt-4 text-sm font-semibold">
        찾지 못하셨나요? 아래에 문의를 남겨 주세요.
      </p>
      <p className="mt-1 break-keep text-sm text-ink-sub">
        운영시간 평일 10:00~19:00 (주말, 공휴일 제외). 답변이 등록되면
        알림톡으로 알려 드려요.
      </p>
    </section>
  );
}
