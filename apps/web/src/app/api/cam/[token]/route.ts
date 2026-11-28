import { camRoute } from "@/server/cam-route";
import { camState, claimPhoneLink } from "@/server/phone";

/** Opening the QR link claims it for this phone. */
export const POST = camRoute<{ token: string }>(async ({ params, meta }) =>
  claimPhoneLink(params.token, meta),
);

/** What the phone shows now. `?visible=0` while the page is hidden (it doesn't count as use). */
export const GET = camRoute<{ token: string }>(async ({ request, params, meta }) =>
  camState(params.token, {
    ...meta,
    visible: new URL(request.url).searchParams.get("visible") !== "0",
  }),
);
