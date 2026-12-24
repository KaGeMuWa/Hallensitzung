import nodemailer from "nodemailer";

interface SendMailOptions {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const from =
  process.env.EMAIL_FROM ||
  process.env.SMTP_FROM ||
  "noreply@platzhalter.local";

let smtpTransport: nodemailer.Transporter | null = null;

function getSMTPTransport(): nodemailer.Transporter {
  if (!smtpTransport) {
    if (process.env.NODE_ENV === "production" && !process.env.SMTP_HOST) {
      throw new Error("SMTP_HOST is required in production");
    }
    const port = Number(process.env.SMTP_PORT || 1025);
    smtpTransport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "127.0.0.1",
      port,
      secure: port === 465,
      // The defaults wait up to 2 minutes, which hides blocked ports.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      // Logs the SMTP conversation (passwords are masked, mail content is left out).
      logger: process.env.SMTP_DEBUG === "true",
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" }
        : undefined,
    });
  }
  return smtpTransport;
}

function describeError(err: unknown): string {
  const e = err as {
    message?: string;
    code?: string;
    command?: string;
    responseCode?: number;
  };
  return [
    e?.message || String(err),
    e?.code && `code=${e.code}`,
    e?.command && `command=${e.command}`,
    e?.responseCode && `responseCode=${e.responseCode}`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Logs the mail settings and whether the SMTP server accepts our login. */
export async function checkMailConnection(): Promise<void> {
  console.log(
    `[mail] host=${process.env.SMTP_HOST || "(not set)"} port=${process.env.SMTP_PORT || "(not set)"} ` +
      `user=${process.env.SMTP_USER ? "set" : "(not set)"} pass=${process.env.SMTP_PASS ? "set" : "(not set)"} from=${from}`
  );
  try {
    await getSMTPTransport().verify();
    console.log("[mail] SMTP connection and login OK");
  } catch (err) {
    console.error(`[mail] SMTP check failed: ${describeError(err)}`);
  }
}

export async function sendMail(options: SendMailOptions): Promise<void> {
  const label = `to=${options.to} subject="${options.subject}"`;
  const start = Date.now();
  console.log(`[mail] Sending ${label}`);
  try {
    const info = await getSMTPTransport().sendMail({
      from,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
    console.log(
      `[mail] Accepted by server ${label} after ${Date.now() - start}ms: ${info.response}`
    );
  } catch (err) {
    console.error(
      `[mail] Failed ${label} after ${Date.now() - start}ms: ${describeError(err)}`
    );
    throw err;
  }
}
