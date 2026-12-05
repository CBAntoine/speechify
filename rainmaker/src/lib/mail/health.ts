import "server-only";
import { mailState } from "./store";

// Will email from this address land in inboxes? For a custom domain (Google
// Workspace), that depends on four DNS records: SPF and DKIM prove the email
// is really from you, DMARC says what to do when it isn't, MX sends replies
// to Gmail. Looked up over Google's public DNS-over-HTTPS.

export interface HealthCheck {
  name: "SPF" | "DKIM" | "DMARC" | "Replies";
  ok: boolean | null;
  detail: string;
  fix?: string;
}

export interface DomainHealth {
  domain: string;
  kind: "gmail" | "custom";
  checks: HealthCheck[];
  checkedAt: string;
}

const CONSUMER = new Set(["gmail.com", "googlemail.com"]);

async function lookup(name: string, type: "TXT" | "MX"): Promise<string[] | null> {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { Status?: number; Answer?: { type: number; data: string }[] };
    if (j.Status === 3) return [];
    if (j.Status !== 0) return null;
    const want = type === "TXT" ? 16 : 15;
    return (j.Answer ?? []).filter((a) => a.type === want).map((a) => a.data.replace(/"\s+"/g, "").replace(/^"|"$/g, "").trim());
  } catch {
    return null;
  }
}

const unknown = (name: HealthCheck["name"]): HealthCheck => ({ name, ok: null, detail: "Couldn't look this up right now. Try again in a minute." });

export async function domainHealth(address?: string): Promise<DomainHealth> {
  const state = await mailState();
  const from = (address || state.settings.sendAs || state.account?.email || "").toLowerCase();
  const domain = from.split("@")[1] ?? "";
  const checkedAt = new Date().toISOString();
  if (!domain) return { domain: "", kind: "custom", checks: [], checkedAt };
  if (CONSUMER.has(domain)) {
    const ok = (name: HealthCheck["name"], detail: string): HealthCheck => ({ name, ok: true, detail });
    return {
      domain,
      kind: "gmail",
      checkedAt,
      checks: [
        ok("SPF", "Google vouches for email from @gmail.com addresses."),
        ok("DKIM", "Google signs every email from @gmail.com addresses."),
        ok("DMARC", "gmail.com publishes its own policy."),
        ok("Replies", "Replies come back to this Gmail inbox."),
      ],
    };
  }

  const [root, dkim, dmarc, mx] = await Promise.all([lookup(domain, "TXT"), lookup(`google._domainkey.${domain}`, "TXT"), lookup(`_dmarc.${domain}`, "TXT"), lookup(domain, "MX")]);
  const checks: HealthCheck[] = [];

  if (root === null) checks.push(unknown("SPF"));
  else {
    const spf = root.find((t) => /^v=spf1\b/i.test(t));
    checks.push(
      spf && /include:_spf\.google\.com/i.test(spf)
        ? { name: "SPF", ok: true, detail: "Your domain says Google may send its email." }
        : {
            name: "SPF",
            ok: false,
            detail: spf ? "Your domain's sender record doesn't include Google." : "Your domain has no sender record (SPF).",
            fix: spf
              ? `At your domain host, edit the TXT record that starts with v=spf1 and add include:_spf.google.com before the last word (for example: v=spf1 include:_spf.google.com ~all).`
              : `At your domain host (where you bought ${domain}), add a TXT record for ${domain} with the value: v=spf1 include:_spf.google.com ~all`,
          }
    );
  }

  if (dkim === null) checks.push(unknown("DKIM"));
  else
    checks.push(
      dkim.some((t) => /v=DKIM1/i.test(t) || /p=/.test(t))
        ? { name: "DKIM", ok: true, detail: "Google signs your email." }
        : {
            name: "DKIM",
            ok: false,
            detail: "Your email isn't signed, so some inboxes treat it as suspicious.",
            fix: "In admin.google.com: Apps → Google Workspace → Gmail → Authenticate email → Generate new record. Add the TXT record it shows at your domain host, wait an hour, then press Start authentication.",
          }
    );

  if (dmarc === null) checks.push(unknown("DMARC"));
  else {
    const rec = dmarc.find((t) => /^v=DMARC1\b/i.test(t));
    checks.push(
      rec
        ? { name: "DMARC", ok: true, detail: `Your domain has a policy (${/p=(\w+)/i.exec(rec)?.[1] ?? "set"}).` }
        : {
            name: "DMARC",
            ok: false,
            detail: "No DMARC policy. Gmail and Yahoo expect one from anyone sending in bulk.",
            fix: `At your domain host, add a TXT record named _dmarc (for _dmarc.${domain}) with the value: v=DMARC1; p=none`,
          }
    );
  }

  if (mx === null) checks.push(unknown("Replies"));
  else
    checks.push(
      mx.some((r) => /google(mail)?\.com\.?$/i.test(r))
        ? { name: "Replies", ok: true, detail: "Replies come back to Gmail, where Rainmaker sees them." }
        : {
            name: "Replies",
            ok: false,
            detail: "Email to this domain doesn't go to Gmail, so Rainmaker can't see replies.",
            fix: "Send from your Gmail address instead (Email → Settings), or point your domain's mail (MX) at Google Workspace.",
          }
    );

  return { domain, kind: "custom", checks, checkedAt };
}
