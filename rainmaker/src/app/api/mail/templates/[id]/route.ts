import { HttpError, readBody, route, type IdParams } from "@/lib/http";
import { mailState } from "@/lib/mail/store";
import { deleteTemplate, fillTemplate, saveTemplate } from "@/lib/mail/templates";

// One template: edit (PATCH), delete (DELETE), fill in for someone (POST).

export const dynamic = "force-dynamic";

export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ name?: string; subject?: string; body?: string }>(req);
  return Response.json({ template: await saveTemplate({ id: (await params).id, ...b }, "user") });
});

export const DELETE = route(async (_req: Request, { params }: IdParams) => {
  await deleteTemplate((await params).id);
  return Response.json({ ok: true });
});

export const POST = route(async (req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const tpl = (await mailState()).templates.find((t) => t.id === id);
  if (!tpl) throw new HttpError(404, "Template not found");
  const b = await readBody<{ email?: string; leadId?: string; name?: string }>(req);
  return Response.json(await fillTemplate(tpl, b));
});
