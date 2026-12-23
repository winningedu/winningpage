import { KIND_LABEL, ORG_TYPE_LABEL } from "@winning/shared/qna/labels.js";
import {
  QNA_BODY_MAX,
  QNA_ORG_TYPES,
  QNA_TITLE_MAX,
  type QnaKind,
} from "@winning/shared/qna/posts.js";
import { type FormEvent, useState } from "react";
import AttachmentField from "@/pages/qna/AttachmentField";
import { useDiscardUpload } from "@/pages/qna/api";
import FaqPreview from "@/pages/qna/FaqPreview";
import { type FieldErrors, validate } from "@/pages/qna/formValues";
import { SECRET_SCOPE } from "@/pages/qna/labels";
import type { IntroInput, QnaFormValues } from "@/pages/qna/types";

// 글쓰기와 수정 공용 입력(결정 12, 13, 15, 21). 모든 칸에 레이블, 오류는 칸 아래 글과 aria-invalid 로 알린다.
// 수정에서는 유형을 바꿀 수 없다.

interface FieldErrorProps {
  id: string;
  message: string | undefined;
}

interface QnaPostFormProps {
  heading: string;
  initialValues: QnaFormValues;
  /** 작성자 칸에 보일 "이름 (소속)". */
  authorLabel: string;
  /** 도입 문의를 고르면 담당자 이름 칸에 미리 채울 계정 이름. */
  accountName: string;
  kindLocked: boolean;
  submitLabel: string;
  submitting: boolean;
  submitError: string | null;
  /** dropUpload 는 서버가 거절하며 이미 지운 첨부를 목록에서 뺀다. */
  onSubmit: (
    values: QnaFormValues,
    dropUpload: (attachmentId: string) => void,
  ) => void;
  /** 아직 글에 붙지 않은 첨부를 버린 뒤 부른다. */
  onCancel: () => void;
}

const KIND_ORDER: QnaKind[] = ["usage", "intro", "etc"];

const INPUT_CLASS =
  "mt-2 w-full rounded-[0.625rem] border border-line bg-white px-4 py-3 text-base outline-hidden focus:border-primary aria-invalid:border-red-600";

export default function QnaPostForm({
  heading,
  initialValues,
  authorLabel,
  accountName,
  kindLocked,
  submitLabel,
  submitting,
  submitError,
  onSubmit,
  onCancel,
}: QnaPostFormProps) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [uploading, setUploading] = useState(false);
  const discard = useDiscardUpload();

  function set<K extends keyof QnaFormValues>(key: K, value: QnaFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function setIntro<K extends keyof IntroInput>(key: K, value: IntroInput[K]) {
    setValues((current) => ({
      ...current,
      intro: { ...current.intro, [key]: value },
    }));
  }

  function chooseKind(kind: QnaKind) {
    setValues((current) => ({
      ...current,
      kind,
      intro:
        kind === "intro" && current.intro.contactName === ""
          ? { ...current.intro, contactName: accountName }
          : current.intro,
    }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const form = event.currentTarget;
      requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    onSubmit(values, dropUpload);
  }

  function dropUpload(attachmentId: string) {
    setValues((current) => ({
      ...current,
      attachments: current.attachments.filter(
        (item) => item.id !== attachmentId,
      ),
    }));
  }

  function cancel() {
    for (const attachment of values.attachments) {
      if (attachment.pending) discard.mutate(attachment.id);
    }
    onCancel();
  }

  const fieldProps = (key: keyof FieldErrors) => ({
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${key}-error` : undefined,
  });

  return (
    <main className="min-h-screen bg-white pt-16 text-ink">
      <div className="mx-auto w-full max-w-[50rem] px-5 pb-20 pt-10 sm:px-8 sm:pt-14">
        <h1 className="text-2xl font-bold">{heading}</h1>
        <div className="mt-6">
          <FaqPreview />
        </div>

        <form noValidate onSubmit={submit} className="mt-8 flex flex-col gap-6">
          {kindLocked ? (
            <div>
              <p className="text-sm font-semibold">문의 유형</p>
              <p className="mt-2 text-base">
                {values.kind ? KIND_LABEL[values.kind] : null}
              </p>
            </div>
          ) : (
            <fieldset {...fieldProps("kind")}>
              <legend className="text-sm font-semibold">
                문의 유형 (필수)
              </legend>
              <div className="mt-2 flex flex-wrap gap-4">
                {KIND_ORDER.map((kind) => (
                  <label
                    key={kind}
                    className="flex items-center gap-2 text-base"
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={kind}
                      checked={values.kind === kind}
                      onChange={() => chooseKind(kind)}
                      aria-invalid={errors.kind ? true : undefined}
                      className="h-4 w-4 accent-primary"
                    />
                    {KIND_LABEL[kind]}
                  </label>
                ))}
              </div>
              <FieldError id="kind" message={errors.kind} />
            </fieldset>
          )}

          {values.kind === "intro" ? (
            <div className="grid grid-cols-1 gap-4 rounded-2xl border border-line p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="qna-org-name" className="text-sm font-semibold">
                  기관(학교)명 (필수)
                </label>
                <input
                  id="qna-org-name"
                  value={values.intro.orgName}
                  maxLength={100}
                  onChange={(event) => setIntro("orgName", event.target.value)}
                  className={INPUT_CLASS}
                  {...fieldProps("intro.orgName")}
                />
                <FieldError
                  id="intro.orgName"
                  message={errors["intro.orgName"]}
                />
              </div>
              <div>
                <label htmlFor="qna-org-type" className="text-sm font-semibold">
                  기관 유형 (필수)
                </label>
                <select
                  id="qna-org-type"
                  value={values.intro.orgType}
                  onChange={(event) =>
                    setIntro(
                      "orgType",
                      event.target.value as IntroInput["orgType"],
                    )
                  }
                  className={INPUT_CLASS}
                  {...fieldProps("intro.orgType")}
                >
                  <option value="">골라 주세요</option>
                  {QNA_ORG_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ORG_TYPE_LABEL[type]}
                    </option>
                  ))}
                </select>
                <FieldError
                  id="intro.orgType"
                  message={errors["intro.orgType"]}
                />
              </div>
              <div>
                <label htmlFor="qna-contact" className="text-sm font-semibold">
                  담당자 이름 (필수)
                </label>
                <input
                  id="qna-contact"
                  value={values.intro.contactName}
                  maxLength={50}
                  onChange={(event) =>
                    setIntro("contactName", event.target.value)
                  }
                  className={INPUT_CLASS}
                  {...fieldProps("intro.contactName")}
                />
                <FieldError
                  id="intro.contactName"
                  message={errors["intro.contactName"]}
                />
              </div>
              <div>
                <label htmlFor="qna-users" className="text-sm font-semibold">
                  예상 이용 인원 (필수)
                </label>
                <input
                  id="qna-users"
                  inputMode="numeric"
                  value={values.intro.expectedUsers}
                  onChange={(event) =>
                    setIntro(
                      "expectedUsers",
                      event.target.value.replace(/\D/g, ""),
                    )
                  }
                  className={INPUT_CLASS}
                  {...fieldProps("intro.expectedUsers")}
                />
                <FieldError
                  id="intro.expectedUsers"
                  message={errors["intro.expectedUsers"]}
                />
              </div>
            </div>
          ) : null}

          <div>
            <label htmlFor="qna-author" className="text-sm font-semibold">
              작성자
            </label>
            <input
              id="qna-author"
              readOnly
              value={authorLabel}
              aria-describedby="qna-author-hint"
              className={`${INPUT_CLASS} bg-gray-50 text-ink-sub`}
            />
            <p id="qna-author-hint" className="mt-1 text-xs text-ink-sub">
              로그인한 계정의 이름과 소속이 들어가요.
            </p>
          </div>

          <div>
            <label htmlFor="qna-title" className="text-sm font-semibold">
              제목 (필수)
            </label>
            <input
              id="qna-title"
              value={values.title}
              maxLength={QNA_TITLE_MAX}
              onChange={(event) => set("title", event.target.value)}
              className={INPUT_CLASS}
              {...fieldProps("title")}
            />
            <FieldError id="title" message={errors.title} />
          </div>

          <div>
            <label htmlFor="qna-body" className="text-sm font-semibold">
              내용 (필수)
            </label>
            <textarea
              id="qna-body"
              rows={10}
              value={values.body}
              maxLength={QNA_BODY_MAX}
              onChange={(event) => set("body", event.target.value)}
              className={`${INPUT_CLASS} resize-y`}
              {...fieldProps("body")}
            />
            <div className="mt-1 flex justify-between gap-3 text-xs text-ink-sub">
              <p className="break-keep">
                이름, 연락처, 주민등록번호 같은 개인정보는 적지 마세요. 공개
                글은 누구나 볼 수 있어요.
              </p>
              <p className="shrink-0">{`${values.body.length} / ${QNA_BODY_MAX}`}</p>
            </div>
            <FieldError id="body" message={errors.body} />
          </div>

          <AttachmentField
            attachments={values.attachments}
            onChange={(update) =>
              setValues((current) => ({
                ...current,
                attachments: update(current.attachments),
              }))
            }
            onUploadingChange={setUploading}
          />

          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-2 text-base">
              <input
                type="checkbox"
                checked={values.isSecret}
                onChange={(event) => set("isSecret", event.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              비밀글로 쓰기 ({SECRET_SCOPE})
            </label>
            <p className="break-keep text-sm text-ink-sub">
              비밀글도 제목은 모두에게 보여요. 제목에 개인정보를 적지 마세요.
            </p>
          </div>

          <p className="break-keep rounded-2xl bg-gray-50 p-4 text-xs text-ink-sub">
            문의를 처리하려고 작성자 이름, 소속, 문의 내용을 이용해요. 문의는
            3년 보관한 뒤 파기해요. 자세한 내용은 개인정보처리방침에서 확인할 수
            있어요.
          </p>

          {submitError ? (
            <p role="alert" className="text-sm text-red-600">
              {submitError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={cancel}
              className="h-11 rounded-[0.625rem] border border-line px-6 text-sm font-semibold"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="h-11 rounded-[0.625rem] bg-primary px-6 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

function FieldError({ id, message }: FieldErrorProps) {
  if (!message) return null;
  return (
    <p id={`${id}-error`} className="mt-1 text-sm text-red-600">
      {message}
    </p>
  );
}
