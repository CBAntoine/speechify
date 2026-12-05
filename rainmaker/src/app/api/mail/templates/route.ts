import { readBody, route } from "@/lib/http";
import { mailState } from "@/lib/mail/store";
import { saveTemplate } from "@/lib/mail/templates";
import { TEMPLATE_VARS } from "@/lib/mail/text";

// Saved emails with blanks like {{first_name}}.

export const dynamic = "force-dynamic";

export const GET = route(async () => Response.json({ templates: (await mailState()).templates, blanks: TEMPLATE_VARS }));

export const POST = route(async (req: Request) => {
  const b = await readBody<{ name?: string; subject?: string; body?: string }>(req);
  return Response.json({ template: await saveTemplate({ name: b.name, subject: b.subject, body: b.body }, "user") });
});
