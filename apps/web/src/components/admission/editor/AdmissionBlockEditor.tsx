import EmptyBoxBlockEditor from "@/components/admission/editor/blocks/EmptyBoxBlockEditor";
import FootnoteBlockEditor from "@/components/admission/editor/blocks/FootnoteBlockEditor";
import GroupBlockEditor from "@/components/admission/editor/blocks/GroupBlockEditor";
import HeadingBlockEditor from "@/components/admission/editor/blocks/HeadingBlockEditor";
import NoteBlockEditor from "@/components/admission/editor/blocks/NoteBlockEditor";
import PlainListBlockEditor from "@/components/admission/editor/blocks/PlainListBlockEditor";
import PreTextBlockEditor from "@/components/admission/editor/blocks/PreTextBlockEditor";
import TableBlockEditor from "@/components/admission/editor/TableBlockEditor";
import type { TableBlock } from "@/lib/admissionDoc";

// Block.kind 디스패처(편집판). AdmissionSectionView/blocks/renderBlock.jsx
// (표시판)와 나란한 구조지만 재사용하지 않는다 — 표시판은 Gate B 바이트
// 계약 보호 대상이라 편집 관심사를 섞으면 안 된다.
// universityName/sectionLabel은 table 블록의 xlsx 파일명 구성용으로만
// TableBlockEditor에 전달한다(선택 — 없어도 동작).
export type AdmissionBlock = Record<string, unknown> & {
  kind: string;
  text?: string;
  message?: string;
  reason?: string;
  title?: string;
};

type AdmissionBlockEditorProps = {
  section?: unknown;
  block: AdmissionBlock;
  onChange: (block: AdmissionBlock) => void;
  universityName?: string | undefined;
  sectionLabel?: string | undefined;
};

export default function AdmissionBlockEditor({
  section,
  block,
  onChange,
  universityName,
  sectionLabel,
}: AdmissionBlockEditorProps) {
  switch (block.kind) {
    case "table":
      return (
        // AdmissionBlock은 이 파일의 느슨한 로컬 타입, TableBlockEditor는 admissionDoc의
        // 엄격한 TableBlock 유니온을 요구한다 — kind==="table" 분기라 실제로는 항상
        // TableBlock 모양이다.
        <TableBlockEditor
          section={section as string}
          block={block as TableBlock}
          onChange={onChange}
          universityName={universityName}
          sectionLabel={sectionLabel}
        />
      );
    case "note":
      return <NoteBlockEditor block={block} onChange={onChange} />;
    case "emptyBox":
      return <EmptyBoxBlockEditor block={block} onChange={onChange} />;
    case "heading":
      return <HeadingBlockEditor block={block} onChange={onChange} />;
    case "preText":
      return <PreTextBlockEditor block={block} onChange={onChange} />;
    case "plainList":
      return <PlainListBlockEditor block={block} onChange={onChange} />;
    case "footnote":
      return <FootnoteBlockEditor block={block} onChange={onChange} />;
    case "group":
      // 중첩 children 표 편집기로 디스패치(자기 자신을 다시 부르는 순환 —
      // 표시판 renderBlock ⇄ GroupView와 같은 구조다). 열리는 축은 children
      // 표 내부뿐이고, 제목·구성은 잠겨 있다 — GroupBlockEditor 주석 참고.
      return (
        <GroupBlockEditor
          section={section}
          block={block}
          onChange={onChange}
          universityName={universityName}
          sectionLabel={sectionLabel}
        />
      );
    case "rawHtml":
      return (
        <p className="p-2 text-[11px] text-gray-400">
          원본 HTML(레거시)은 이 편집기에서 수정할 수 없습니다(레거시 승계
          콘텐츠, 사유: {block.reason || "미상"}).
        </p>
      );
    default:
      return (
        <p className="p-2 text-[11px] font-bold text-red-500">
          알 수 없는 블록 종류: {String(block.kind)}
        </p>
      );
  }
}
