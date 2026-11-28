import { labRoute } from "@/server/http";
import { createPhoneLink, disconnectPhone, phoneStatus } from "@/server/phone";

/** Whether a phone is connected to this computer's session, and the photos it sent. */
export const GET = labRoute<{ labId: string }>(async ({ params, guest }) =>
  phoneStatus(params.labId, guest),
);

/** "Use my phone's camera": a new QR link for this computer. */
export const POST = labRoute<{ labId: string }>(async ({ userId, params, guest }) =>
  createPhoneLink(userId, params.labId, guest),
);

/** "Disconnect phone". */
export const DELETE = labRoute<{ labId: string }>(async ({ params, guest }) => {
  await disconnectPhone(params.labId, guest);
});
