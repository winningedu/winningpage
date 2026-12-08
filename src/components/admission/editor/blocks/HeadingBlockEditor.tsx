import { useId } from "react";
import ImeSafeInput from "@/components/admission/editor/ImeSafeInput";

interface HeadingBlock {
  kind: string;
  text?: string;
  [key: string]: unknown;
}

type HeadingBlockEditorProps = {
  block: HeadingBlock;
  onChange: (block: HeadingBlock) => void;
};

// HeadingBlock 최소 편집기 — text 하나.
export default function HeadingBlockEditor({
  block,
  onChange,
}: HeadingBlockEditorProps) {
  const inputId = useId();
  return (
    <div className="p-2">
      <label
        htmlFor={inputId}
        className="mb-1 block text-[11px] font-bold text-gray-500"
      >
        소제목
      </label>
      <ImeSafeInput
        id={inputId}
        type="text"
        value={block.text ?? ""}
        onCommit={(text) => onChange({ ...block, text })}
        className="admission-cell-editor-input w-full border border-line px-2 py-1 text-xs"
      />
    </div>
  );
}
