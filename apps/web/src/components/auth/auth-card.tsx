import type { ReactNode } from "react";

export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div>
      <h1 className="font-display text-page leading-[1]">{title}</h1>
      {description ? (
        <p className="mt-3 text-body leading-relaxed text-ink-muted">{description}</p>
      ) : null}
      <div className="mt-8 border-t-2 border-ink pt-6">{children}</div>
      {footer ? (
        <div className="mt-8 border-t border-line pt-5 text-small text-ink-muted">{footer}</div>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="border border-danger/40 bg-danger-soft px-3 py-2.5 text-small text-danger"
    >
      {message}
    </p>
  );
}
