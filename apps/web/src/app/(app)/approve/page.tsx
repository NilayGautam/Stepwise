import type { Metadata } from "next";

import { ApproveForm } from "@/components/rooms/approve-form";
import { requireUser } from "@/server/auth";
import { labChoices } from "@/server/labs";

export const metadata: Metadata = { title: "Approve a computer" };

/** On the owner's phone: let a shared computer open one lab (spec/Tech.md, Room codes). */
export default async function ApprovePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; lab?: string }>;
}) {
  const user = await requireUser();
  const { code, lab } = await searchParams;
  return (
    <div className="mx-auto max-w-lg px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
      <h1 className="font-display text-page leading-none">Approve a computer</h1>
      <p className="mt-3 text-body leading-relaxed text-ink-muted">
        On the lab computer, go to the join page and choose Approve from my phone. Enter the code it
        shows, then pick the lab to open there.
      </p>
      <ApproveForm labs={await labChoices(user.id)} initialCode={code ?? ""} initialLab={lab} />
    </div>
  );
}
