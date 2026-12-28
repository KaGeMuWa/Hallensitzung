import {
  betterAuth,
  generateId,
  type AuthContext,
  type BetterAuthPlugin,
} from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  sessionMiddleware,
} from "better-auth/api";
import { jwt, admin, twoFactor } from "better-auth/plugins";
import { Pool } from "pg";
import { z } from "zod";
import {
  sendUserInviteMail,
  sendVerificationMail,
} from "./mail-templates";

const port = process.env.FRONTEND_PORT || "3000";

const INVITE_VALID_DAYS = 7;

const appURL = process.env.BETTER_AUTH_URL || `http://localhost:${port}`;

/** Emails a link to choose a password. Links from earlier invitations stop working. */
async function sendInvite(
  context: AuthContext,
  user: { id: string; name: string; email: string }
) {
  const { adapter, internalAdapter } = context;
  const token = generateId(24);
  const identifier = `reset-password:${token}`;
  await internalAdapter.createVerificationValue({
    identifier,
    value: user.id,
    expiresAt: new Date(Date.now() + INVITE_VALID_DAYS * 24 * 60 * 60 * 1000),
  });
  try {
    await sendUserInviteMail(
      user,
      `${appURL}/set-password?token=${token}`,
      INVITE_VALID_DAYS
    );
  } catch (err) {
    await internalAdapter.deleteVerificationByIdentifier(identifier);
    throw err;
  }
  // Only after the new link is on its way, so a failed email leaves the old one intact
  await adapter.deleteMany({
    model: "verification",
    where: [
      { field: "value", value: user.id },
      { field: "identifier", operator: "starts_with", value: "reset-password:" },
      { field: "identifier", operator: "ne", value: identifier },
    ],
  });
}

const resendInvite = {
  id: "resend-invite",
  endpoints: {
    resendInvite: createAuthEndpoint(
      "/admin/resend-invite",
      {
        method: "POST",
        body: z.object({ userId: z.string() }),
        use: [sessionMiddleware],
      },
      async (ctx) => {
        const caller = ctx.context.session.user as { role?: string };
        if (caller.role !== "admin") {
          throw new APIError("FORBIDDEN", {
            code: "YOU_ARE_NOT_ALLOWED_TO_CREATE_USERS",
            message: "You are not allowed to invite users",
          });
        }
        const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
        if (!user) {
          throw new APIError("NOT_FOUND", {
            code: "USER_NOT_FOUND",
            message: "User not found",
          });
        }
        // Verified means the user has already chosen a password
        if (user.emailVerified) {
          throw new APIError("CONFLICT", {
            code: "INVITE_ALREADY_ACCEPTED",
            message: "The user has already accepted the invitation",
          });
        }
        try {
          await sendInvite(ctx.context, user);
        } catch {
          throw new APIError("BAD_GATEWAY", {
            code: "INVITE_EMAIL_FAILED",
            message: "The invitation email could not be sent",
          });
        }
        return ctx.json({ status: true });
      }
    ),
  },
} satisfies BetterAuthPlugin;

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

      try {
        await sendInvite(ctx.context, user);
      } catch {
        // Without the link the account is unusable, so remove it to allow a retry
        await ctx.context.internalAdapter.deleteUser(user.id);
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
    resendInvite,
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
