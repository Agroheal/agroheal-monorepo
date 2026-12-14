/** "120 / 500 characters" under a text box; turns amber near the limit. */
export default function CharCounter({ value, max }: { value: string; max: number }) {
  const used = value.length;
  const near = used >= max * 0.9;
  return (
    <p className={`text-right text-xs ${near ? "font-medium text-amber-700" : "text-gray-400"}`}>
      {used} / {max} characters{used >= max ? " (limit reached)" : ""}
    </p>
  );
}
