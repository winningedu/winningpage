// W17 내정보관리(스펙 3절). 입력, 확인, 조회 전용 세 단계.
// 최종확인은 저장(PATCH) 뒤 확정(POST confirm) 두 번 호출한다(결정 47). 확정이 실패하면 다시 누르면 된다.
// 본사 대행은 확정 전에 같은 칸을 고쳐 저장(PATCH)만 하고 최종확인은 학교 관리자가 한다.
// 검사 패턴은 서버 apps/api/_routes/console/org-info.ts 와 같다.

import { useMutation, useQuery } from "@tanstack/react-query";
import { EMAIL_PATTERN } from "@winning/shared/common/email.js";
import { CONSOLE_ERROR } from "@winning/shared/console/contract.js";
import {
  type OrgInfoConfirmRequest,
  orgInfoConfirmResponseSchema,
} from "@winning/shared/console/org-info/confirm.js";
import {
  type OrgInfoPatchRequest,
  orgInfoPatchResponseSchema,
  orgInfoResponseSchema,
} from "@winning/shared/console/org-info.js";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { HOMEPAGE_PREFIX, withoutBareScheme } from "@/lib/homepage";
import { ApiError, api } from "@/lib/http/client";
import { cn } from "@/lib/utils";
import { CONSOLE_BASE, findMenuItem, menuLabel } from "@/pages/console/menu";
import Notice from "@/pages/console/Notice";
import PageHeader from "@/pages/console/PageHeader";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";
import TextField from "@/pages/console/TextField";
import { useToast } from "@/pages/console/Toast";
import { useConsoleMe } from "@/pages/console/useConsoleMe";

type FieldKey = (typeof FIELDS)[number]["key"];

type Values = Record<FieldKey, string>;

type Mode = "edit" | "confirm" | "locked";

const MAX_LENGTH = 200;
const PHONE = /^[0-9-]+$/;
const HOMEPAGE = /^https?:\/\/\S+$/;

const PHONE_ERROR = "숫자와 하이픈만 쓸 수 있어요. 예: 02-123-4567";

const FIELDS = [
  { key: "name", label: "기관명(필수)", required: true },
  { key: "address", label: "주소" },
  { key: "mainPhone", label: "대표번호", pattern: PHONE, error: PHONE_ERROR },
  {
    key: "contactPhone",
    label: "담당자 전화",
    pattern: PHONE,
    error: PHONE_ERROR,
  },
  {
    key: "contactMobile",
    label: "담당자 핸드폰",
    pattern: PHONE,
    error: PHONE_ERROR,
  },
  {
    key: "homepage",
    label: "홈페이지 주소",
    pattern: HOMEPAGE,
    error:
      "주소 형식이 맞지 않아요. http:// 또는 https://로 시작하게 써 주세요",
  },
  {
    key: "contactEmail",
    label: "담당자 이메일",
    pattern: EMAIL_PATTERN,
    error: "이메일 형식이 맞지 않아요. 예: manager@hanbit.hs.kr",
  },
] as const;

const ORG_INFO_KEY = ["console", "org-info"] as const;

function isConflict(error: unknown, code: string): error is ApiError {
  return (
    error instanceof ApiError && error.status === 409 && error.code === code
  );
}

function valuesOf(info: z.output<typeof orgInfoResponseSchema>): Values {
  return {
    name: info.name,
    address: info.address ?? "",
    mainPhone: info.mainPhone ?? "",
    contactPhone: info.contactPhone ?? "",
    contactMobile: info.contactMobile ?? "",
    homepage: info.homepage ?? "",
    contactEmail: info.contactEmail ?? "",
  };
}

function validate(values: Values): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};
  for (const field of FIELDS) {
    const value = values[field.key].trim();
    if ("required" in field && value === "") {
      errors[field.key] = "기관명을 입력해 주세요";
    } else if (value.length > MAX_LENGTH) {
      errors[field.key] = `${MAX_LENGTH}자 이하로 써 주세요`;
    } else if (
      "pattern" in field &&
      value !== "" &&
      !field.pattern.test(value)
    ) {
      errors[field.key] = field.error;
    }
  }
  return errors;
}

const ROWS: [FieldKey, FieldKey | "code"][] = [
  ["name", "address"],
  ["mainPhone", "contactPhone"],
  ["contactMobile", "homepage"],
  ["contactEmail", "code"],
];
const labelOf = (key: FieldKey) =>
  FIELDS.find((f) => f.key === key)?.label ?? key;

export default function OrgInfoPage() {
  const { me, reload } = useConsoleMe();
  const menuItem = findMenuItem(`${CONSOLE_BASE}/org-info`);
  const title = menuItem ? menuLabel(menuItem, me.tenant.orgType) : "";
  const toast = useToast();
  const proxy = me.kind === "hq_proxy";
  const [code, setCode] = useState<string | null>(null);
  // 화면을 그린 기관과 마지막으로 본 갱신 시각. 저장과 최종확인이 이 값을 서버에 되돌려 보낸다.
  const [seen, setSeen] = useState<{
    tenantId: string;
    updatedAt: string;
  } | null>(null);
  const [values, setValues] = useState<Values | null>(null);
  const [mode, setMode] = useState<Mode>("edit");
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});

  // 다시 읽을 때마다 새 객체로 받아(structuralSharing 끔) 화면 값을 서버 값으로 되돌린다.
  const info = useQuery({
    queryKey: ORG_INFO_KEY,
    queryFn: ({ signal }) =>
      api.get("console/org-info", { signal }).json(orgInfoResponseSchema),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    structuralSharing: false,
  });
  const loaded = info.data;
  useEffect(() => {
    if (!loaded) return;
    setCode(loaded.code);
    setSeen({ tenantId: loaded.tenantId, updatedAt: loaded.updatedAt });
    const next = valuesOf(loaded);
    if (!loaded.infoConfirmedAt && next.homepage === "") {
      next.homepage = HOMEPAGE_PREFIX;
    }
    setValues(next);
    setMode(loaded.infoConfirmedAt ? "locked" : "edit");
    setErrors({});
  }, [loaded]);
  const load = () => info.refetch();

  const patchInfo = useMutation({
    mutationFn: (body: OrgInfoPatchRequest) =>
      api
        .patch("console/org-info", { json: body })
        .json(orgInfoPatchResponseSchema),
  });
  const confirmInfo = useMutation({
    mutationFn: (body: OrgInfoConfirmRequest) =>
      api
        .post("console/org-info/confirm", { json: body })
        .json(orgInfoConfirmResponseSchema),
  });
  const saving = patchInfo.isPending || confirmInfo.isPending;

  if (info.isError) {
    return (
      <>
        <PageHeader title={title} />
        <div className="flex flex-col items-start gap-3 px-4 md:px-8 lg:px-12">
          <Notice tone="Danger">
            기관 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
          </Notice>
          <Button onClick={() => void load()}>다시 시도</Button>
        </div>
      </>
    );
  }

  const readOnly = mode !== "edit";
  const locked = mode === "locked";
  const trimmed = (v: Values) => ({
    name: v.name.trim(),
    address: v.address.trim(),
    mainPhone: v.mainPhone.trim(),
    contactPhone: v.contactPhone.trim(),
    contactMobile: v.contactMobile.trim(),
    homepage: v.homepage.trim(),
    contactEmail: v.contactEmail.trim(),
  });

  // 기관이 바뀐 세션이면 me 를 다시 읽어 화면이 실제 세션을 따르게 한다.
  const sessionChanged = async (error: ApiError) => {
    toast.show({ tone: "Error", message: error.detail });
    await reload();
  };

  const toConfirm = () => {
    if (!values) return;
    const cleaned = { ...values, homepage: withoutBareScheme(values.homepage) };
    setValues(cleaned);
    const found = validate(cleaned);
    setErrors(found);
    if (Object.keys(found).length === 0) setMode("confirm");
  };

  // 본사 대행은 저장만 한다. 확정은 학교 관리자 몫이라 조회 전용으로 잠그지 않는다.
  const proxySave = async () => {
    if (!values || !seen) return;
    const cleaned = { ...values, homepage: withoutBareScheme(values.homepage) };
    setValues(cleaned);
    const found = validate(cleaned);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    try {
      const saved = await patchInfo.mutateAsync({
        ...trimmed(cleaned),
        tenantId: seen.tenantId,
      });
      setSeen({ tenantId: seen.tenantId, updatedAt: saved.updatedAt });
      if (cleaned.homepage === "") {
        setValues({ ...cleaned, homepage: HOMEPAGE_PREFIX });
      }
      toast.show({ tone: "Success", message: "저장했어요" });
    } catch (error) {
      if (isConflict(error, CONSOLE_ERROR.SESSION_CHANGED)) {
        await sessionChanged(error);
        return;
      }
      if (isConflict(error, CONSOLE_ERROR.ALREADY_CONFIRMED)) {
        await load();
        return;
      }
      toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
    }
  };

  const finalSave = async () => {
    if (!values || !seen) return;
    let saved: { updatedAt: string };
    try {
      saved = await patchInfo.mutateAsync({
        ...trimmed(values),
        tenantId: seen.tenantId,
      });
    } catch (error) {
      if (isConflict(error, CONSOLE_ERROR.SESSION_CHANGED)) {
        await sessionChanged(error);
        return;
      }
      if (isConflict(error, CONSOLE_ERROR.ALREADY_CONFIRMED)) {
        await load();
        return;
      }
      if (error instanceof ApiError && error.status === 400) {
        const restored =
          values.homepage === ""
            ? { ...values, homepage: HOMEPAGE_PREFIX }
            : values;
        setValues(restored);
        setMode("edit");
        setErrors(validate(restored));
        return;
      }
      toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
      return;
    }
    try {
      await confirmInfo.mutateAsync({
        tenantId: seen.tenantId,
        updatedAt: saved.updatedAt,
      });
      setMode("locked");
      await reload();
    } catch (error) {
      if (isConflict(error, CONSOLE_ERROR.SESSION_CHANGED)) {
        await sessionChanged(error);
        return;
      }
      if (isConflict(error, CONSOLE_ERROR.INFO_CHANGED)) {
        toast.show({ tone: "Error", message: error.detail });
        await load();
        return;
      }
      if (isConflict(error, CONSOLE_ERROR.ALREADY_CONFIRMED)) {
        await load();
        return;
      }
      toast.show({ tone: "Error", message: SAVE_FAILED_MESSAGE });
    }
  };

  const inputClass = (key: FieldKey | "code") => {
    if (key === "code") return "border-0 bg-surface-muted text-ink-sub";
    if (locked) return "bg-surface-muted text-ink-sub";
    if (mode === "confirm") return "text-ink-sub";
    return undefined;
  };

  return (
    <>
      <PageHeader
        title={title}
        subtitle={
          mode === "confirm"
            ? "최종확인으로 저장하면 조회 전용이 돼요. 바꾸려면 본사에 요청해야 해요"
            : "기관 기본 정보를 등록하고 조회합니다"
        }
      />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (mode !== "edit") return;
          if (proxy) void proxySave();
          else toConfirm();
        }}
        className="flex max-w-content flex-col gap-5 px-4 md:gap-6 md:px-8 lg:px-12"
      >
        {values && (
          <div className="flex flex-col gap-5">
            {ROWS.map(([left, right]) => (
              <div key={left} className="grid gap-5 md:grid-cols-2 md:gap-4">
                <TextField
                  label={labelOf(left)}
                  value={values[left]}
                  readOnly={readOnly}
                  error={errors[left]}
                  inputClassName={inputClass(left)}
                  onChange={(e) =>
                    setValues({ ...values, [left]: e.target.value })
                  }
                />
                {right === "code" ? (
                  <TextField
                    label="소속코드"
                    value={code ?? ""}
                    disabled
                    inputClassName={inputClass("code")}
                  />
                ) : (
                  <TextField
                    label={labelOf(right)}
                    value={values[right]}
                    readOnly={readOnly}
                    error={errors[right]}
                    inputClassName={inputClass(right)}
                    onChange={(e) =>
                      setValues({ ...values, [right]: e.target.value })
                    }
                  />
                )}
              </div>
            ))}
            <p className="text-app-label text-ink-sub">
              {locked
                ? "입력값은 모두 조회만 가능해요"
                : "소속코드는 바꿀 수 없어요"}
            </p>
          </div>
        )}
        {values && mode === "locked" && (
          <Notice tone="Info">
            저장했어요. 이제 조회만 할 수 있어요. 바꾸려면 본사에 요청해 주세요
          </Notice>
        )}
        {values && mode === "edit" && (
          <div className="flex">
            <Button
              type="submit"
              disabled={saving}
              className={cn(buttonBase, "bg-primary text-primary-foreground")}
            >
              저장
            </Button>
          </div>
        )}
        {values && mode === "confirm" && (
          <div className="flex gap-2 max-md:flex-col">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                if (values.homepage === "") {
                  setValues({ ...values, homepage: HOMEPAGE_PREFIX });
                }
                setMode("edit");
              }}
              className={cn(buttonBase, "border-line text-primary")}
            >
              수정하기
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => void finalSave()}
              className={cn(buttonBase, "bg-primary text-primary-foreground")}
            >
              최종확인(저장)
            </Button>
          </div>
        )}
      </form>
    </>
  );
}

const buttonBase =
  "h-11 rounded-lg px-5 text-app-label font-semibold max-md:w-full md:h-10";
