import { betterAuth, generateId } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt, admin, twoFactor, organization } from "better-auth/plugins";
import { Pool } from "pg";
import {
  sendOrganizationInviteMail,
  sendUserInviteMail,
  sendVerificationMail,
} from "./mail-templates";

const port = process.env.FRONTEND_PORT || "3000";

const INVITE_VALID_DAYS = 7;

const appURL = process.env.BETTER_AUTH_URL || `http://localhost:${port}`;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

/** The organization the user worked in last, or else the one they joined first. */
async function findDefaultOrganization(userId: string): Promise<string | null> {
  const { rows } = await pool.query(
    `SELECT m."organizationId" AS id
     FROM member m
     WHERE m."userId" = $1
     ORDER BY (
       SELECT MAX(s."updatedAt") FROM session s
       WHERE s."userId" = m."userId" AND s."activeOrganizationId" = m."organizationId"
     ) DESC NULLS LAST, m."createdAt"
     LIMIT 1`,
    [userId]
  );
  return rows[0]?.id ?? null;
}

export const auth = betterAuth({
  baseURL: appURL,
  database: pool,
  databaseHooks: {
    session: {
      create: {
        // BetterAuth starts every session without an active organization
        async before(session) {
          return {
            data: {
              ...session,
              activeOrganizationId: await findDefaultOrganization(session.userId),
            },
          };
        },
      },
    },
  },
  emailVerification: {
    sendOnSignUp: true,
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
      issuer: "Platzhalter",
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
    organization({
      async sendInvitationEmail({ id, email, organization, inviter }) {
        await sendOrganizationInviteMail(
          email,
          inviter.user.name,
          organization.name,
          `${appURL}/accept-invitation?id=${id}`
        );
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
