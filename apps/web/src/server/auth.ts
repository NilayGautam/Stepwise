import "server-only";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { captcha } from "better-auth/plugins";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { db, type Db } from "./db/client";
import * as schema from "./db/schema";
import { actionEmail, sendEmail } from "./email";
import { env } from "./env";
import { purgeUserData } from "./purge";

function createAuth(database: Db) {
  const e = env();
  const google =
    e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET } }
      : undefined;
  return betterAuth({
    baseURL: e.APP_URL,
    secret: e.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database, { provider: "pg", schema }),
    trustedOrigins: [e.APP_URL],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail(
          actionEmail({
            to: user.email,
            subject: "Reset your Stepwise password",
            intro: "Someone asked to reset the password for your Stepwise account.",
            action: "Choose a new password",
            url,
            outro: "If this wasn't you, you can ignore this email. The link expires in 1 hour.",
          }),
        );
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(
          actionEmail({
            to: user.email,
            subject: "Confirm your email for Stepwise",
            intro: `Hi ${user.name.split(" ")[0] ?? ""}, confirm your email to open your Lab Locker.`,
            action: "Confirm email",
            url,
            outro: "If you didn't create a Stepwise account, you can ignore this email.",
          }),
        );
      },
    },
    socialProviders: google,
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await purgeUserData(user.id);
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
      useSecureCookies: e.APP_URL.startsWith("https://"),
    },
    plugins: [
      // Bot protection on account creation and password reset (spec/Tech.md, Quotas and abuse).
      // The client sends the Turnstile token in the x-captcha-response header.
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: e.TURNSTILE_SECRET_KEY,
        endpoints: ["/sign-up/email", "/request-password-reset"],
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let cached: { database: Db; auth: Auth } | undefined;

export function auth(): Auth {
  const database = db();
  if (cached?.database !== database) cached = { database, auth: createAuth(database) };
  return cached.auth;
}

/** The signed-in user for this request, or null. Cached per request. */
export const currentSession = cache(async () => {
  // Read the request first: that marks the page as rendered per request, so a build never
  // pre-renders it and never needs a database.
  const requestHeaders = await headers();
  return auth().api.getSession({ headers: requestHeaders });
});

/** The signed-in, verified user; redirects to sign-in otherwise. */
export async function requireUser() {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  return session.user;
}

export class UnauthorizedError extends Error {}

/** For route handlers: the user id or an UnauthorizedError. */
export async function userIdOrThrow(): Promise<string> {
  const session = await currentSession();
  if (!session) throw new UnauthorizedError();
  return session.user.id;
}
