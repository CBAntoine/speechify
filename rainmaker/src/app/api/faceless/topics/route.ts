import { topicIdeas } from "@/lib/faceless/make";
import { readBody, route } from "@/lib/http";

export const maxDuration = 120;

export const POST = route(async (req: Request) => {
  const b = await readBody<{ formatId?: string; count?: number }>(req);
  const topics = await topicIdeas(typeof b.formatId === "string" && b.formatId ? b.formatId : undefined, typeof b.count === "number" ? b.count : 6);
  return Response.json({ topics });
});
