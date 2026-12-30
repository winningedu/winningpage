import { QNA_ERROR } from "@winning/shared/qna/posts.js";
import {
  checkUploadFile,
  QNA_POST_FILE_COUNT,
  QNA_POST_TOTAL_BYTES,
  type QnaMime,
} from "@winning/shared/qna/uploads.js";
import { Paperclip, X } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { useDiscardUpload, useUploadAttachment } from "@/pages/qna/api";
import { qnaCodeMessage, qnaErrorMessage } from "@/pages/qna/errors";
import { mimeOf } from "@/pages/qna/formValues";
import type { FormAttachment } from "@/pages/qna/types";

// 첨부 칸(결정 13: jpg, png, pdf, 5개, 합계 30MB). 고르면 바로 올리고, 이번 화면에서 올린 첨부(pending)를 빼면 버린다.
// 글당 한도는 등록과 수정 정의자 함수가 연결 뒤 다시 센다(WC113). 여기서는 미리 막아 헛걸음을 줄인다.

interface AttachmentFieldProps {
  attachments: FormAttachment[];
  onChange: (update: (list: FormAttachment[]) => FormAttachment[]) => void;
  onUploadingChange: (uploading: boolean) => void;
}

const INPUT_ID = "qna-attachments";

export default function AttachmentField({
  attachments,
  onChange,
  onUploadingChange,
}: AttachmentFieldProps) {
  const upload = useUploadAttachment();
  const discard = useDiscardUpload();
  const [error, setError] = useState<string | null>(null);

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    setError(null);
    onUploadingChange(true);
    let count = attachments.length;
    let total = attachments.reduce((sum, item) => sum + item.byteSize, 0);
    try {
      for (const file of files) {
        const mime = mimeOf(file);
        const invalid = checkUploadFile({
          fileName: file.name,
          mimeType: mime,
          byteSize: file.size,
        });
        if (invalid) {
          setError(qnaCodeMessage(invalid));
          return;
        }
        if (
          count + 1 > QNA_POST_FILE_COUNT ||
          total + file.size > QNA_POST_TOTAL_BYTES
        ) {
          setError(qnaCodeMessage(QNA_ERROR.ATTACHMENT_LIMIT));
          return;
        }
        const id = await upload.mutateAsync({ file, mime: mime as QnaMime });
        count += 1;
        total += file.size;
        onChange((list) => [
          ...list,
          { id, name: file.name, byteSize: file.size, pending: true },
        ]);
      }
    } catch (uploadError) {
      setError(qnaErrorMessage(uploadError));
    } finally {
      onUploadingChange(false);
    }
  }

  function remove(attachment: FormAttachment) {
    if (attachment.pending) discard.mutate(attachment.id);
    onChange((list) => list.filter((item) => item.id !== attachment.id));
  }

  return (
    <div>
      <label htmlFor={INPUT_ID} className="text-sm font-semibold">
        첨부 파일 (선택)
      </label>
      <p id={`${INPUT_ID}-hint`} className="mt-1 text-xs text-ink-sub">
        jpg, png, pdf 파일을 5개까지, 합계 30MB까지 올릴 수 있어요. 생활기록부
        원문은 받지 않아요.
      </p>
      <input
        id={INPUT_ID}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
        aria-describedby={`${INPUT_ID}-hint`}
        disabled={upload.isPending}
        onChange={addFiles}
        className="mt-2 block w-full text-sm file:mr-3 file:rounded-[0.625rem] file:border file:border-line file:bg-white file:px-4 file:py-2 file:text-sm file:font-semibold"
      />
      {upload.isPending ? (
        <p className="mt-2 text-xs text-ink-sub">파일을 올리는 중이에요.</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      ) : null}
      {attachments.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2">
          {attachments.map((attachment) => (
            <li
              key={attachment.id}
              className="flex items-center justify-between gap-2 rounded-[0.625rem] border border-line px-3 py-2 text-sm"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Paperclip aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span className="truncate">{attachment.name}</span>
              </span>
              <button
                type="button"
                onClick={() => remove(attachment)}
                aria-label={`${attachment.name} 빼기`}
                className="shrink-0 rounded-full p-1 text-ink-sub hover:text-red-600"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
