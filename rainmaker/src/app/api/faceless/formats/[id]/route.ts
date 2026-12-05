import { deleteFormat } from "@/lib/faceless/make";
import { route, type IdParams } from "@/lib/http";

export const DELETE = route(async (_req: Request, { params }: IdParams) => {
  await deleteFormat((await params).id);
  return Response.json({ ok: true });
});
