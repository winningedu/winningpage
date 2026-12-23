// AdminForm 과 uploadSectionFiles 의 안내. 알림창과 브라우저 확인창 대신 토스트와 확인 대화상자를 쓴다.
// (뒤로가기 popstate 의 이탈 확인은 동기 응답이 필요해 window.confirm 그대로라 여기서 다루지 않는다.)

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const storage = vi.hoisted(() => ({ uploads: [] as string[] }));

vi.mock("@/pages/admin/engine/api", () => ({
  issueUpload: async (_section: string, file: { fileName: string }) => ({
    path: `tmp-${file.fileName}`,
    uploadUrl: `https://up/${file.fileName}`,
  }),
  previewUpload: async (_section: string, path: string) =>
    `https://read/${path}`,
  removeUploads: async () => {},
}));
vi.mock("@/lib/storage/signedUpload", () => ({
  putSignedUpload: async (url: string) => {
    storage.uploads.push(url);
  },
}));

import { Toaster, toast } from "@/components/ui/toast";
import { boardConfigs } from "@/pages/admin/configs/board";
import {
  AdminForm,
  uploadSectionFiles,
} from "@/pages/admin/shared/AdminEngine";
import {
  ConfirmAdminHost,
  confirmAdmin,
} from "@/pages/admin/shared/confirmAdmin";

function renderForm(
  validate?: (form: unknown) => unknown,
  fields: Record<string, unknown>[] = [
    { key: "name", label: "이름", type: "text" },
  ],
) {
  const onSave = vi.fn();
  render(
    <>
      <AdminForm
        config={
          {
            title: "테스트",
            table: "t",
            order: "id",
            columns: [],
            fields,
            ...(validate ? { validate } : {}),
          } as never
        }
        mode="create"
        row={null}
        createDefaults={{ name: "프리필" }}
        onCancel={() => {}}
        onSave={onSave}
        onUpload={(async () => null) as never}
        onRemoveFiles={() => {}}
      />
      <Toaster />
      <ConfirmAdminHost />
    </>,
  );
  return { onSave };
}

function lastToastTitle() {
  return document.querySelector('[data-slot="toast-title"]');
}

beforeEach(() => {
  storage.uploads.length = 0;
});

afterEach(() => {
  toast.close();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AdminForm 저장 전 검증 안내", () => {
  test("필수 항목이 비면 닫을 때까지 남는 경고 토스트를 보이고 저장하지 않는다", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    const addSpy = vi.spyOn(toast, "add");
    const { onSave } = renderForm(undefined, [
      { key: "name", label: "이름", type: "text", required: true },
    ]);

    fireEvent.change(screen.getByDisplayValue("프리필"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(lastToastTitle()).toHaveTextContent("이름 항목을 입력해주세요."),
    );
    expect(addSpy).toHaveBeenCalledWith(
      expect.objectContaining({ priority: "high", timeout: 0 }),
    );
    expect(onSave).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  test("동기 검증이 문구를 돌려주면 토스트로 보이고 저장하지 않는다", async () => {
    const { onSave } = renderForm(() => "값을 다시 확인해 주세요.");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(lastToastTitle()).toHaveTextContent("값을 다시 확인해 주세요."),
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  test("비동기 검증이 확인창을 기다리는 동안 저장을 연달아 눌러도 한 번만 저장한다", async () => {
    let finish: (error: string | null) => void = () => {};
    const validate = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve;
        }),
    );
    const { onSave } = renderForm(validate);

    const save = screen.getByRole("button", { name: "저장" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(validate).toHaveBeenCalledTimes(1);

    finish(null);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  test("비동기 검증의 확인창을 취소한 뒤 다시 저장해 확인하면 정확히 한 번 저장한다", async () => {
    const validate = vi.fn(async () =>
      (await confirmAdmin({ title: "계속할까요?" })) ? null : "취소했습니다.",
    );
    const { onSave } = renderForm(validate);
    const save = screen.getByRole("button", { name: "저장" });

    fireEvent.click(save);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "취소",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.click(save);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "확인",
      }),
    );
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(validate).toHaveBeenCalledTimes(2);
  });

  test("비동기 검증이 문구를 돌려주면 토스트로 보이고 저장하지 않는다", async () => {
    const { onSave } = renderForm(async () => "저장하지 않았습니다.");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(lastToastTitle()).toHaveTextContent("저장하지 않았습니다."),
    );
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("uploadSectionFiles 안내", () => {
  test("용량 초과는 닫을 때까지 남는 경고 토스트로 알리고 올리지 않는다", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    render(<Toaster />);
    const big = new File([new Uint8Array(2 * 1024 * 1024)], "big.png", {
      type: "image/png",
    });

    const result = await uploadSectionFiles("notices", big, {
      key: "image",
      imageSpec: { maxMB: 1 },
    } as never);

    expect(result).toEqual([]);
    await waitFor(() =>
      expect(lastToastTitle()).toHaveTextContent("파일 용량이 너무 큽니다."),
    );
    expect(storage.uploads).toEqual([]);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  test("규격이 다른 이미지는 확인창에서 취소하면 올리지 않고, 계속하면 올린다", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 200, height: 200, close: () => {} })),
    );
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<ConfirmAdminHost />);
    const file = new File(["x"], "a.png", { type: "image/png" });
    const field = {
      key: "image",
      imageSpec: { width: 100, height: 100 },
    } as never;

    const cancelled = uploadSectionFiles("notices", file, field);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("이미지 규격이 다릅니다.");
    expect(dialog).toHaveTextContent("100x100 필요, 현재 200x200");
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    await expect(cancelled).resolves.toEqual([]);
    expect(storage.uploads).toEqual([]);

    const accepted = uploadSectionFiles("notices", file, field);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "계속",
      }),
    );
    await expect(accepted).resolves.toHaveLength(1);
    expect(storage.uploads).toHaveLength(1);
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});

describe("교육칼럼 배너(썸네일) 비율 경고", () => {
  function uploadBanner(width: number, height: number) {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width, height, close: () => {} })),
    );
    const galleries = boardConfigs.galleries as unknown as {
      fields: { key: string }[];
    };
    const field = galleries.fields.find((f) => f.key === "image_urls");
    const file = new File(["x"], "banner.png", { type: "image/png" });
    return uploadSectionFiles("galleries", file, field as never);
  }

  test("4:3 이 아니면 확인창에서 취소하면 올리지 않고, 계속하면 올린다", async () => {
    render(<ConfirmAdminHost />);

    const cancelled = uploadBanner(362, 298);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("4:3 비율 필요, 현재 362x298");
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    await expect(cancelled).resolves.toEqual([]);
    expect(storage.uploads).toEqual([]);

    const accepted = uploadBanner(362, 298);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "계속",
      }),
    );
    await expect(accepted).resolves.toHaveLength(1);
    expect(storage.uploads).toHaveLength(1);
  });

  test("1200x900 은 묻지 않고 올린다", async () => {
    render(<ConfirmAdminHost />);

    await expect(uploadBanner(1200, 900)).resolves.toHaveLength(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("AdminForm 저장하지 않은 변경사항 이탈 확인", () => {
  function renderDirtyForm() {
    const onCancel = vi.fn();
    const confirmSpy = vi.spyOn(window, "confirm");
    render(
      <>
        <AdminForm
          config={
            {
              title: "테스트",
              table: "t",
              order: "id",
              columns: [],
              fields: [{ key: "name", label: "이름", type: "text" }],
            } as never
          }
          mode="create"
          row={null}
          createDefaults={{ name: "프리필" }}
          onCancel={onCancel}
          onSave={vi.fn()}
          onUpload={(async () => null) as never}
          onRemoveFiles={() => {}}
        />
        <ConfirmAdminHost />
      </>,
    );
    fireEvent.change(screen.getByDisplayValue("프리필"), {
      target: { value: "고침" },
    });
    return { onCancel, confirmSpy };
  }

  test("고친 폼에서 취소를 누르면 확인 대화상자가 뜨고, 돌아가기를 고르면 폼이 그대로 열려 있다", async () => {
    const { onCancel, confirmSpy } = renderDirtyForm();

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "저장하지 않은 변경사항이 있습니다. 나가시겠습니까?",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("고침")).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  test("대화상자에서 나가기를 확인하면 폼을 닫는다", async () => {
    const { onCancel, confirmSpy } = renderDirtyForm();

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "나가기" }));

    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  test("고치지 않은 폼은 묻지 않고 바로 닫는다", () => {
    const onCancel = vi.fn();
    render(
      <AdminForm
        config={
          {
            title: "테스트",
            table: "t",
            order: "id",
            columns: [],
            fields: [{ key: "name", label: "이름", type: "text" }],
          } as never
        }
        mode="create"
        row={null}
        createDefaults={{ name: "프리필" }}
        onCancel={onCancel}
        onSave={vi.fn()}
        onUpload={(async () => null) as never}
        onRemoveFiles={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "취소" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
