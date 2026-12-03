import { HttpError, readBody, route } from "@/lib/http";
import { OPTIONAL, type SetupId } from "@/lib/setup";
import { update } from "@/lib/store";

// The Setup screen's "Skip for now" and "Set it up anyway" on an optional
// item. Skipped items drop off Today's "Finish setting up" card.

export const POST = route(async (req: Request) => {
  const b = await readBody<{ id?: string; skip?: boolean }>(req);
  const id = String(b.id ?? "") as SetupId;
  if (!OPTIONAL.includes(id)) throw new HttpError(400, "Only optional items can be skipped");
  const skipped = await update((db) => {
    const now = new Set(db.setup?.skipped ?? []);
    if (b.skip === false) now.delete(id);
    else now.add(id);
    db.setup = { skipped: [...now] };
    return db.setup.skipped;
  });
  return Response.json({ skipped });
});
