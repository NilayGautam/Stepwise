import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Runner } from "@/components/runner/runner";
import { pageActor } from "@/server/access";
import { AppError } from "@/server/errors";
import { labState } from "@/server/labs";

export const metadata: Metadata = { title: "Lab" };

export default async function LabPage({
  params,
  searchParams,
}: {
  params: Promise<{ labId: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const [{ labId }, { step }] = await Promise.all([params, searchParams]);
  const actor = await pageActor(labId);
  const state = await labState(actor.userId, labId).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  return (
    <Runner key={step ?? "default"} initial={step ? { ...state, currentStepId: step } : state} />
  );
}
