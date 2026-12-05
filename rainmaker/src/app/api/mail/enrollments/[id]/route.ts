import { route, type IdParams } from "@/lib/http";
import { stopEnrollment } from "@/lib/mail/sequences";

// Stop one person's follow-ups.

export const dynamic = "force-dynamic";

export const DELETE = route(async (_req: Request, { params }: IdParams) => Response.json({ enrollment: await stopEnrollment((await params).id) }));
