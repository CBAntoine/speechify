import { readBody, route } from "@/lib/http";
import { MailError } from "@/lib/mail/google";
import { mailOverview } from "@/lib/mail/overview";
import { gmailCeiling, sanitizeMailSettings } from "@/lib/mail/plan";
import { randomToken } from "@/lib/mail/seal";
import { updateMail } from "@/lib/mail/store";
import type { MailSettings } from "@/lib/mail/types";
import { siteUrl } from "@/lib/site";

// The Email screen: everything at a glance (GET), and its settings (PATCH).

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => Response.json(await mailOverview(siteUrl(req))));

export const PATCH = route(async (req: Request) => {
  const b = await readBody<Partial<MailSettings> & { newWebhookSecret?: boolean }>(req);
  const settings = await updateMail((mail) => {
    const next = sanitizeMailSettings(b, mail.settings, gmailCeiling(mail.account));
    const account = mail.account;
    if (next.sendAs && account && next.sendAs !== account.email && !account.aliases?.some((a) => a.email === next.sendAs))
      throw new MailError("Gmail doesn't list that address under \"Send mail as\". Add it in Gmail's settings first, then connect Gmail again.", "invalid");
    if (next.webhookUrl && (!next.webhookSecret || b.newWebhookSecret)) next.webhookSecret = `whsec_${randomToken(24)}`;
    mail.settings = next;
    return next;
  });
  return Response.json({ settings });
});
