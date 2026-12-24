interface CheckListProps {
  items: { id: string; label: string }[];
  selected: string[];
  error: string | undefined;
  onChange: (ids: string[]) => void;
}

// 여럿 고르기. 고른 값의 id 목록을 돌려준다.
export default function CheckList({
  items,
  selected,
  error,
  onChange,
}: CheckListProps) {
  return (
    <>
      <div className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-white p-3">
        {items.map((item) => (
          <label
            key={item.id}
            className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
          >
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={selected.includes(item.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...selected, item.id]
                    : selected.filter((id) => id !== item.id),
                )
              }
            />
            {item.label}
          </label>
        ))}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </>
  );
}
