// 멘토 지원서 폼 필드 행 레이아웃 래퍼 — docs/mentor-apply-spec.md §6-4(2컬럼 필드 행) / § 반응형 전략.
//
// 시안 폼은 "한 줄에 필드 1개" 와 "한 줄에 필드 2개" 두 배치만 쓴다. 배치 책임을 각 필드
// 컴포넌트가 아니라 이 래퍼가 지도록 분리해서, 필드 프리미티브(인풋·셀렉트·칩 그룹 등)는
// 항상 폭 100% 로만 그려지면 되게 했다.
//
// ⚠ 2컬럼 가로 gap 은 시안에 17(368+17+368=753, 대부분의 행)과 26(363.5+26+363.5, 섹션2
//    "입시 이력 / 최종 등록한 합격 전형" 행 3375:4140 단 1건)이 섞여 있다 — 명세 §6-10 #3 /
//    확인 항목 26. **17(1.0625rem)로 통일**했다. 근거 2가지:
//      ① 빈도 — 2컬럼 행 전체에서 26 은 예외 1건뿐이고 나머지는 전부 17이다.
//      ② 정합성 — 17 이어야 컬럼 폭이 정수 368 로 떨어지고 카드 내부 콘텐츠 폭 753 과 정확히
//         맞는다(363.5 는 0.5px 단위라 렌더 시 서브픽셀 경계가 생긴다).
//    26 쪽을 정본으로 뒤집더라도 이 파일의 상수 한 줄만 바꾸면 된다.
import type { ReactNode } from "react";

interface FormFieldRowProps {
  columns?: 1 | 2;
  children?: ReactNode;
}

const COLUMN_CLASSES: Record<number, string> = {
  1: "flex flex-col",
  // <md(768) 에서는 1컬럼 스택(명세 § 반응형 전략 §6 행). 스택 시 세로 간격은 카드의
  // 필드군 gap 과 같은 26 을 써서 1컬럼 행과 리듬이 어긋나지 않게 한다.
  2: "grid grid-cols-1 gap-y-6.5 md:grid-cols-2 md:gap-x-4.25 md:gap-y-0",
};

export default function FormFieldRow({
  columns = 1,
  children,
}: FormFieldRowProps) {
  // Tailwind JIT 스캐너가 못 잡는 템플릿 조립(`grid-cols-${n}`)을 피하려고 리터럴 lookup 을 쓴다
  // (명세 § 반응형 전략 원칙 4, ServiceSection.jsx:3-9 규약). 미등록 키는 폴백 없이 깨뜨린다.
  return <div className={COLUMN_CLASSES[columns]}>{children}</div>;
}
