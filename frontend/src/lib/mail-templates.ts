import { sendMail } from "./mail";

interface LinkMailOptions {
  to: string;
  subject: string;
  /** Plain-text paragraphs shown above the link */
  paragraphs: string[];
  linkLabel: string;
  link: string;
  footer: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The link is also shown in full, since hidden link targets look like phishing to spam filters. */
async function sendLinkMail(options: LinkMailOptions): Promise<void> {
  const { to, subject, paragraphs, linkLabel, link, footer } = options;
  const href = escapeHtml(link);
  await sendMail({
    to,
    subject,
    text: [...paragraphs, `${linkLabel}:\n${link}`, footer].join("\n\n"),
    html: `<!DOCTYPE html>
<html lang="de">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="font-family: sans-serif; line-height: 1.5; color: #222;">
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
<p>${escapeHtml(linkLabel)}:<br><a href="${href}">${href}</a></p>
<p style="color: #666;">${escapeHtml(footer)}</p>
</body>
</html>`,
  });
}

export function sendVerificationMail(user: { name: string; email: string }, link: string) {
  return sendLinkMail({
    to: user.email,
    subject: "Bitte bestätigen Sie Ihre E-Mail-Adresse",
    paragraphs: [
      `Hallo ${user.name},`,
      "für diese E-Mail-Adresse wurde ein Konto bei Platzhalter angelegt. Bitte bestätigen Sie die Adresse, damit Sie sich anmelden können.",
    ],
    linkLabel: "E-Mail-Adresse bestätigen",
    link,
    footer: "Wenn Sie kein Konto angelegt haben, können Sie diese E-Mail ignorieren.",
  });
}

export function sendUserInviteMail(
  user: { name: string; email: string },
  link: string,
  validDays: number
) {
  return sendLinkMail({
    to: user.email,
    subject: "Ihr Zugang zu Platzhalter",
    paragraphs: [
      `Hallo ${user.name},`,
      "für Sie wurde ein Konto bei Platzhalter angelegt, der Sitzplanung für Veranstaltungen. Bitte legen Sie Ihr Passwort fest, danach können Sie sich anmelden.",
    ],
    linkLabel: "Passwort festlegen",
    link,
    footer: `Der Link ist ${validDays} Tage gültig. Wenn Sie diese Einladung nicht erwartet haben, können Sie die E-Mail ignorieren.`,
  });
}

export function sendOrganizationInviteMail(
  email: string,
  inviterName: string,
  organizationName: string,
  link: string
) {
  return sendLinkMail({
    to: email,
    subject: `Einladung zur Organisation ${organizationName}`,
    paragraphs: [
      "Hallo,",
      `${inviterName} lädt Sie ein, der Organisation „${organizationName}“ bei Platzhalter beizutreten.`,
    ],
    linkLabel: "Einladung annehmen",
    link,
    footer: "Der Link ist 48 Stunden gültig. Wenn Sie diese Einladung nicht erwartet haben, können Sie die E-Mail ignorieren.",
  });
}
