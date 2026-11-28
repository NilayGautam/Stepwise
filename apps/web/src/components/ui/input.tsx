import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export const inputClass =
  "w-full rounded-sm border border-line-strong bg-surface px-3 text-body text-ink transition-[border-color,box-shadow] duration-100 placeholder:text-ink-faint hover:border-ink focus-visible:border-pen focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pen/25 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-danger/20";

/**
 * A manual's blank: no box, just the line, with the student's writing above it in ballpoint
 * blue. Used for answers in the step runner.
 */
export const blankClass =
  "w-full rounded-none border-0 border-b-[1.5px] border-ink bg-transparent px-1 text-lead text-pen transition-[border-color,background-color] duration-100 placeholder:text-ink-faint hover:bg-surface-sunken focus-visible:border-pen focus-visible:bg-pen-soft/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(inputClass, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(inputClass, "min-h-28 resize-y py-2.5 leading-relaxed", className)}
      {...props}
    />
  );
}
