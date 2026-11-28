import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { FinishView } from "@/components/finish/finish-view";
import { pageActor } from "@/server/access";
import { AppError } from "@/server/errors";
import { labState } from "@/server/labs";

export const metadata: Metadata = { title: "Finish" };

export default async function FinishPage({ params }: { params: Promise<{ labId: string }> }) {
  const { labId } = await params;
  const actor = await pageActor(labId);
  const state = await labState(actor.userId, labId).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  if (!state.template || (state.template.status !== "ready" && state.status !== "finished")) {
    redirect(`/labs/${labId}`);
  }
  return <FinishView initial={state} />;
}
