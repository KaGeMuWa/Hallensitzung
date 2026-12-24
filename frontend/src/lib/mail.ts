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
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" }
        : undefined,
    });
  }
  return smtpTransport;
}

export async function sendMail(options: SendMailOptions): Promise<void> {
  await getSMTPTransport().sendMail({
    from,
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
  });
}
