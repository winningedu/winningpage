import { PRODUCT_ERROR } from "@winning/shared/products/contract.js";
import { useId, useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/http/client";
import {
  type ProductCategory,
  useCreateCategory,
  useUpdateCategory,
} from "@/pages/admin/products/api";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastSuccess } from "@/pages/admin/shared/adminToast";

interface CategoryDialogProps {
  categories: readonly ProductCategory[];
  onClose: () => void;
}

interface FieldErrors {
  choice?: string;
  name?: string;
}

// 선택 칸의 값. 빈 문자열은 아직 고르지 않은 상태, 이 값은 새로입력하기다.
const NEW_CATEGORY = "__new__";

// 카테고리 추가(PRD-01-1). 기존 카테고리는 설명만 고치고, 새로입력하기는 이름과 설명으로 만든다.
export default function CategoryDialog({
  categories,
  onClose,
}: CategoryDialogProps) {
  const ids = {
    choice: useId(),
    choiceError: useId(),
    name: useId(),
    nameError: useId(),
    description: useId(),
  };
  const [choice, setChoice] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const create = useCreateCategory();
  const update = useUpdateCategory(choice);
  const isNew = choice === NEW_CATEGORY;
  const pending = create.isPending || update.isPending;

  function onChoiceChange(value: string) {
    setChoice(value);
    setErrors({});
    // 기존 카테고리는 지금 설명을 채워 고치게 한다. 그 밖에는 빈 칸이다.
    setDescription(categories.find((c) => c.key === value)?.description ?? "");
  }

  function onSuccess() {
    toastSuccess("저장 완료");
    onClose();
  }

  function onError(error: unknown) {
    if (
      error instanceof ApiError &&
      error.code === PRODUCT_ERROR.PRODUCT_CATEGORY_DUPLICATE
    ) {
      setErrors({ name: "이미 있는 카테고리예요." });
      return;
    }
    reportAdminError("카테고리 저장 실패", error as Error);
  }

  function submit() {
    if (choice === "") {
      setErrors({ choice: "카테고리를 선택해주세요" });
      return;
    }
    if (isNew) {
      if (name.trim() === "") {
        setErrors({ name: "카테고리명을 입력해주세요" });
        return;
      }
      create.mutate({ name, description }, { onSuccess, onError });
      return;
    }
    update.mutate({ description }, { onSuccess, onError });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            카테고리 추가
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.choice}>카테고리(필수)</Label>
            <NativeSelect
              id={ids.choice}
              className="w-full"
              value={choice}
              aria-invalid={errors.choice ? true : undefined}
              aria-describedby={errors.choice ? ids.choiceError : undefined}
              onChange={(event) => onChoiceChange(event.target.value)}
            >
              <NativeSelectOption value="">선택해주세요</NativeSelectOption>
              {categories.map((category) => (
                <NativeSelectOption key={category.key} value={category.key}>
                  {category.name}
                </NativeSelectOption>
              ))}
              <NativeSelectOption value={NEW_CATEGORY}>
                새로입력하기
              </NativeSelectOption>
            </NativeSelect>
            {errors.choice && (
              <p id={ids.choiceError} className="text-sm text-red-600">
                {errors.choice}
              </p>
            )}
          </div>

          {isNew && (
            <div className="flex flex-col gap-2">
              <Label htmlFor={ids.name}>카테고리(필수)</Label>
              <Input
                id={ids.name}
                value={name}
                maxLength={50}
                placeholder="새로운 카테고리명을 입력해주세요"
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? ids.nameError : undefined}
                onChange={(event) => {
                  setName(event.target.value);
                  setErrors({});
                }}
              />
              {errors.name && (
                <p id={ids.nameError} className="text-sm text-red-600">
                  {errors.name}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.description}>설명 문구</Label>
            <Textarea
              id={ids.description}
              value={description}
              maxLength={500}
              placeholder="카테고리에 대한 핵심 설명을 작성해주세요."
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            뒤로가기
          </Button>
          <Button type="button" disabled={pending} onClick={submit}>
            등록
          </Button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
