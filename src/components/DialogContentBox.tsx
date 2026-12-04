import type * as React from "react";
import { AlertDialogContent } from "@/components/ui/alert-dialog";
import { DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// ui의 DialogContent, AlertDialogContent는 암묵적 auto 트랙을 가진 grid라 자식의
// min-width:auto 때문에 끊을 곳 없는 긴 문구가 팝업 폭을 넘겨 넓힌다. ui는 건드리지
// 않고 이 래퍼에서 자식에 min-w-0을 줘 막는다. 높이와 스크롤은 호출부 몫이다.
const MIN_W_0_CHILDREN = "[&>*]:min-w-0";

function DialogContentBox({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent className={cn(MIN_W_0_CHILDREN, className)} {...props} />
  );
}

function AlertDialogContentBox({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogContent>) {
  return (
    <AlertDialogContent
      className={cn(MIN_W_0_CHILDREN, className)}
      {...props}
    />
  );
}

export { AlertDialogContentBox, DialogContentBox };
