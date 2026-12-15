interface Choice<T> {
  value: T;
  label: string;
}

interface RadioChoicesProps<T> {
  legend: string;
  name: string;
  choices: readonly Choice<T>[];
  /** null 은 아무것도 고르지 않은 상태다. */
  selected: T | null;
  onSelect: (value: T) => void;
  children: React.ReactNode;
}

// 라디오 둘 중 하나를 고르고 그 아래에 고른 값에 딸린 입력칸을 둔다.
export default function RadioChoices<T extends string>({
  legend,
  name,
  choices,
  selected,
  onSelect,
  children,
}: RadioChoicesProps<T>) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-4">
        {choices.map((choice) => (
          <label
            key={choice.value}
            className="inline-flex min-h-6 items-center gap-2 py-1 text-sm"
          >
            <input
              type="radio"
              name={name}
              className="size-4 accent-primary"
              checked={selected === choice.value}
              onChange={() => onSelect(choice.value)}
            />
            {choice.label}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}
