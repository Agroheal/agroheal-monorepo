import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Shows a short preview of long seller text with "See more" / "See less".
 * Cuts at a word boundary; long unbroken strings (e.g. pasted links) wrap.
 */
export function ExpandableText({
  text,
  previewChars = 280,
  className,
}: {
  text: string;
  previewChars?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const clean = text.trim();
  const isLong = clean.length > previewChars;

  let preview = clean;
  if (isLong) {
    const cut = clean.slice(0, previewChars);
    const lastSpace = cut.lastIndexOf(" ");
    preview = `${(lastSpace > previewChars * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
  }

  return (
    <div className={className}>
      <p
        className={cn(
          "whitespace-pre-line break-words text-sm leading-relaxed text-gray-600 [overflow-wrap:anywhere]",
        )}
      >
        {open || !isLong ? clean : preview}
      </p>
      {isLong && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-1 text-sm font-semibold text-emerald-700 hover:underline"
        >
          {open ? "See less" : "See more"}
        </button>
      )}
    </div>
  );
}
