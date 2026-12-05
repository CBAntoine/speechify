import { HttpError, readBody, route } from "@/lib/http";
import { deleteList, saveList } from "@/lib/mail/contacts";

// Contact lists: add or rename (POST), delete (DELETE ?name=).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = route(async (req: Request) => {
  const b = await readBody<{ name?: string; from?: string }>(req);
  return Response.json({ lists: await saveList(b.name ?? "", b.from) });
});

export const DELETE = route(async (req: Request) => {
  const name = new URL(req.url).searchParams.get("name");
  if (!name) throw new HttpError(400, "Which list?");
  return Response.json({ lists: await deleteList(name) });
});
