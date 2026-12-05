import { putAsset } from "@/lib/assets";
import { HttpError, route } from "@/lib/http";
import type { MailAttachmentRef } from "@/lib/mail/types";

// Attach a file to an email: it's kept in the app's file store and added
// when the email goes out. Up to 4 MB a file (the most a phone upload can
// carry through the server here).

export const dynamic = "force-dynamic";

const MAX = 4 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|scr|js|vbs|msi|jar|ps1|sh)$/i;

export const POST = route(async (req: Request) => {
  const form = await req.formData().catch(() => {
    throw new HttpError(400, "Send the file as a form upload");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No file");
  if (file.size > MAX) throw new HttpError(413, "That file is over 4 MB. Share a link to it instead.");
  if (BLOCKED.test(file.name)) throw new HttpError(400, "Gmail doesn't allow program files as attachments");
  const type = file.type || "application/octet-stream";
  const assetId = await putAsset(Buffer.from(await file.arrayBuffer()), type);
  const attachment: MailAttachmentRef = { assetId, name: file.name.replace(/[\r\n"\\/]/g, "_").slice(0, 120) || "file", type, size: file.size };
  return Response.json({ attachment });
});
