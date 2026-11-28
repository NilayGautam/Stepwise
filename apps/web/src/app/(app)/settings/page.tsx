import type { Metadata } from "next";

import { SettingsView } from "@/components/settings/settings-view";
import { keyInfo, SUPPORTED_PROVIDERS } from "@/server/apikeys";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <SettingsView
      user={{ name: user.name, email: user.email }}
      initialKey={await keyInfo(user.id)}
      providers={SUPPORTED_PROVIDERS}
    />
  );
}
