import { betterAuth, generateId } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt, admin, twoFactor, organization } from "better-auth/plugins";
import { Pool } from "pg";
import { sendMail } from "./mail";

const port = process.env.FRONTEND_PORT || "3000";

const INVITE_VALID_DAYS = 7;

async function sendInviteEmail(user: { name: string; email: string }, token: string) {
  const baseURL = process.env.BETTER_AUTH_URL || `http://localhost:${port}`;
  const setPasswordURL = `${baseURL}/set-password?token=${token}`;
  await sendMail({
    to: user.email,
    subject: "You have been invited — Platzhalter",
    text: `Hi ${user.name},\n\nAn account was created for you on Platzhalter. Set your password with the link below:\n\n${setPasswordURL}\n\nThe link is valid for ${INVITE_VALID_DAYS} days.`,
    html: `<p>Hi <strong>${user.name}</strong>,</p><p>An account was created for you on Platzhalter. Set your password with the link below:</p><p><a href="${setPasswordURL}">Set password</a></p><p>The link is valid for ${INVITE_VALID_DAYS} days.</p>`,
  });
}

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || `http://localhost:${port}`,
  database: new Pool({
    connectionString: process.env.DATABASE_URL,
  }),
  emailVerification: {
    sendOnSignUp: true,
    // Lets users who never got or lost the first email request a new one by logging in
    sendOnSignIn: true,
    autoSignInAfterVerification: false,
    async sendVerificationEmail({ user, token }) {
      const baseURL = process.env.BETTER_AUTH_URL || `http://localhost:${port}`;
      const verifyURL = `${baseURL}/verify-email?token=${token}`;
      await sendMail({
        to: user.email,
        subject: "Verify your email — Platzhalter",
        text: `Hi ${user.name},\n\nPlease verify your email address by clicking the link below:\n\n${verifyURL}\n\nIf you did not create an account, you can ignore this email.`,
        html: `<p>Hi <strong>${user.name}</strong>,</p><p>Please verify your email address by clicking the link below:</p><p><a href="${verifyURL}">Verify email</a></p><p>If you did not create an account, you can ignore this email.</p>`,
      });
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
        await sendInviteEmail(user, token);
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
        const baseURL = process.env.BETTER_AUTH_URL || `http://localhost:${port}`;
        const acceptURL = `${baseURL}/accept-invitation?id=${id}`;
        await sendMail({
          to: email,
          subject: `Invitation to join ${organization.name}`,
          text: `${inviter.user.name} invited you to join "${organization.name}" on Platzhalter.\n\nAccept the invitation: ${acceptURL}`,
          html: `<p><strong>${inviter.user.name}</strong> invited you to join <strong>${organization.name}</strong> on Platzhalter.</p><p><a href="${acceptURL}">Accept invitation</a></p>`,
        });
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
