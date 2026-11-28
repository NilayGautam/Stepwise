import type { Metadata, Viewport } from "next";

import { CamView } from "@/components/phone/cam-view";

export const metadata: Metadata = {
  title: "Phone camera",
  robots: { index: false, follow: false },
  // The token is in the path: never send it on to images or other sites.
  referrer: "no-referrer",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/**
 * A phone connected to one lab's session by QR code, without signing in (spec/Tech.md, Phone
 * camera for a session). It can only send pictures into that lab.
 */
export default async function CamPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CamView token={token} />;
}
