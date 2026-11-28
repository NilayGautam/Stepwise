import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-xs px-2 text-caption font-semibold [&_svg]:size-3.5",
  {
    variants: {
      tone: {
        neutral: "border border-line-strong text-ink-muted",
        primary: "bg-pen-soft text-pen",
        success: "bg-success-soft text-success",
        warning: "bg-pink-soft text-pink-ink",
        danger: "bg-danger-soft text-danger",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({
  className,
  tone,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
