import { route } from "@/lib/http";
import { domainHealth } from "@/lib/mail/health";

// Will email from this address reach inboxes? (SPF, DKIM, DMARC, replies.)

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => Response.json(await domainHealth(new URL(req.url).searchParams.get("address") ?? undefined)));
