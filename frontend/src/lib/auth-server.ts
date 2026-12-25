import { betterAuth, generateId } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt, admin, twoFactor } from "better-auth/plugins";
import { Pool } from "pg";
import {
  sendUserInviteMail,
  sendVerificationMail,
} from "./mail-templates";

const port = process.env.FRONTEND_PORT || "3000";

const INVITE_VALID_DAYS = 7;

const appURL = process.env.BETTER_AUTH_URL || `http://localhost:${port}`;

export const auth = betterAuth({
  baseURL: appURL,
  database: new Pool({
    connectionString: process.env.DATABASE_URL,
  }),
  emailVerification: {
    // Lets users who never got or lost the first email request a new one by logging in
    sendOnSignIn: true,
    autoSignInAfterVerification: false,
    async sendVerificationEmail({ user, token }) {
      await sendVerificationMail(user, `${appURL}/verify-email?token=${token}`);
    },
  },
  hooks: {
    // Users created on the admin page have no password. They get a link to
    // choose one, which BetterAuth handles as a password reset.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/admin/create-user") return;
      const { user } = (ctx.context.returned ?? {}) as {
        user?: { id: string; name: string; email: string; emailVerified: boolean };
      };
      if (!user || user.emailVerified) return;

      const token = generateId(24);
      try {
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: `reset-password:${token}`,
          value: user.id,
          expiresAt: new Date(Date.now() + INVITE_VALID_DAYS * 24 * 60 * 60 * 1000),
        });
        await sendUserInviteMail(
          user,
          `${appURL}/set-password?token=${token}`,
          INVITE_VALID_DAYS
        );
      } catch {
        // Without the link the account is unusable, so remove it to allow a retry
        await ctx.context.internalAdapter.deleteUser(user.id);
        await ctx.context.internalAdapter.deleteVerificationByIdentifier(`reset-password:${token}`);
        throw new APIError("BAD_GATEWAY", {
          code: "INVITE_EMAIL_FAILED",
          message: "The invitation email could not be sent",
        });
      }
    }),
  },
  emailAndPassword: {
    enabled: true,
    // Every user sees all events and guests, so only admins can add users
    disableSignUp: true,
    requireEmailVerification: true,
    // The link was sent to the user's address, so using it also verifies the email
    async onPasswordReset({ user }) {
      if (user.emailVerified) return;
      const { internalAdapter } = await auth.$context;
      await internalAdapter.updateUser(user.id, { emailVerified: true });
    },
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: true,
        defaultValue: "moderator",
        input: false,
      },
    },
  },
  plugins: [
    admin({
      defaultRole: "moderator",
    }),
    twoFactor({
      issuer: "Hallensitzung KaGeMuWa",
    }),
    jwt({
      jwt: {
        expirationTime: "15m",
        issuer: "platzhalter",
        audience: "platzhalter-api",
      },
      jwks: {
        keyPairConfig: {
          alg: "RS256",
        },
      },
    }),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 1 day
  },
  trustedOrigins: [
    `http://localhost:${process.env.FRONTEND_PORT || "3000"}`,
    ...(process.env.BETTER_AUTH_URL ? [process.env.BETTER_AUTH_URL] : []),
  ],
});
