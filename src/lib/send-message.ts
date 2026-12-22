/** Posts a contact form. Says plainly when it didn't go out, so nobody waits for a reply that isn't coming. */
export async function sendMessage(form: HTMLFormElement): Promise<{ ok: boolean; message: string }> {
  const fields = Object.fromEntries(new FormData(form));
  const res = await fetch("/api/enquiry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(fields) }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { message?: string } | null;
  return { ok: !!res?.ok, message: data?.message || "That didn't send. Please try again in a few minutes." };
}
