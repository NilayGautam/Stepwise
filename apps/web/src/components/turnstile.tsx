"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render: (
    el: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
      "before-interactive-callback"?: () => void;
      "after-interactive-callback"?: () => void;
      appearance?: "always" | "execute" | "interaction-only";
      size?: "normal" | "flexible" | "compact";
    },
  ) => string;
  remove: (id: string) => void;
};

declare global {
  // Declaration merging with the DOM's Window requires an interface.
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * Cloudflare Turnstile. Usually invisible ("interaction-only"); it only shows a challenge when
 * Cloudflare can't verify the visitor automatically.
 */
export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [interactive, setInteractive] = useState(false);
  const callback = useRef(onToken);
  useEffect(() => {
    callback.current = onToken;
  });
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

  useEffect(() => {
    let id: string | undefined;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !ref.current || !window.turnstile || id) return;
      id = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        appearance: "interaction-only",
        size: "flexible",
        callback: (token) => callback.current(token),
        "expired-callback": () => callback.current(null),
        "error-callback": () => callback.current(null),
        "before-interactive-callback": () => setInteractive(true),
        "after-interactive-callback": () => setInteractive(false),
      });
    };
    mount();
    const timer = window.setInterval(mount, 250);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [siteKey]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
      />
      {/* Invisible until a challenge is needed; kept out of layout so it adds no gaps. */}
      <div
        ref={ref}
        className={interactive ? "" : "pointer-events-none absolute h-0 w-0 overflow-hidden"}
      />
    </>
  );
}
