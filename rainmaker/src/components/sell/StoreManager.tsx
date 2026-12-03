"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Bot, Check, ChevronDown, CircleX, CreditCard, ExternalLink, LoaderCircle, RefreshCw, Save, Store, Wallet } from "lucide-react";
import { api, CopyButton, useToast } from "@/components/client";
import { NeedsSetup } from "@/components/NeedsSetup";
import { Switch } from "@/components/ui";
import { ANNUAL_MONTHS, CURRENCIES, dollars, margin } from "@/lib/catalog";
import type { Integrations } from "@/lib/config";
import type { PriceOverride, StoreSettings } from "@/lib/types";

interface OfferRow {
  id: string;
  name: string;
  kind: "plan" | "product";
  category: string;
  slug: string;
  monthly: number;
  setup: number;
  cost: number;
  bundles: string[];
}

function Status({ ok, on, off }: { ok: boolean; on: string; off: string }) {
  return (
    <span className={`badge ${ok ? "good" : "warm"}`}>
      {ok ? <Check size={12} /> : <CircleX size={12} />} {ok ? on : off}
    </span>
  );
}

function marginClass(m: number) {
  return m >= 70 ? "margin-good" : m >= 50 ? "margin-warn" : "margin-bad";
}

export function StoreManager({
  base,
  store,
  offers,
  integrations: i,
  webhooks,
  agentId,
  passwordSet,
}: {
  base: string;
  store: StoreSettings;
  offers: OfferRow[];
  integrations: Integrations;
  webhooks: { stripe: boolean; stripeUrl?: string; stripeError?: string; paypal: boolean; paypalUrl?: string };
  agentId?: string;
  passwordSet: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [s, setS] = useState(store);
  const [prices, setPrices] = useState<Record<string, PriceOverride>>(store.prices);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [agent, setAgent] = useState<{ connected: boolean; name?: string; reason?: string; syncedAt?: string } | null>(null);
  const storeUrl = `${base}/store`;
  const c = s.currency;

  useEffect(() => {
    if (!i.elevenlabs) return;
    api<{ connected: boolean; name?: string; reason?: string; syncedAt?: string }>("/api/elevenlabs/agent")
      .then(setAgent)
      .catch((err) => setAgent({ connected: false, reason: err instanceof Error ? err.message : String(err) }));
  }, [i.elevenlabs]);

  const rows = useMemo(
    () =>
      offers.map((o) => {
        const p = prices[o.id] ?? {};
        const monthly = p.monthly ?? o.monthly;
        const setup = p.setup ?? o.setup;
        return { ...o, price: monthly, setupFee: setup, hidden: Boolean(p.hidden), m: margin(monthly, o.cost) };
      }),
    [offers, prices]
  );
  const avg = Math.round((rows.reduce((a, r) => a + r.m, 0) / rows.length) * 10) / 10;
  const changed = Object.values(prices).filter((p) => p.monthly !== undefined || p.setup !== undefined).length;
  const hiddenCount = rows.filter((r) => r.hidden).length;

  function setPrice(id: string, key: keyof PriceOverride, value: number | boolean | undefined) {
    setPrices((p) => {
      const next = { ...(p[id] ?? {}), [key]: value };
      if (value === undefined || value === false) delete (next as Record<string, unknown>)[key];
      return { ...p, [id]: next };
    });
  }

  async function save() {
    setSaving(true);
    try {
      await api("/api/sell/settings", { method: "PUT", json: { ...s, prices } });
      toast("Saved. The store and the sales assistant use the new settings now.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSaving(false);
    }
  }

  async function connect(provider: "stripe" | "paypal") {
    setBusy(provider);
    try {
      const r = await api<{ url: string; reused: boolean }>("/api/payments/setup", { method: "POST", json: { provider } });
      toast(`${provider === "stripe" ? "Stripe" : "PayPal"} ${r.reused ? "was already connected" : "is connected"}: Sales updates itself.`);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  }

  async function syncAgent() {
    setBusy("agent");
    try {
      const r = await api<{ agentId: string; created: boolean; tools: number }>("/api/elevenlabs/agent", { method: "POST" });
      toast(r.created ? `Created your sales assistant in ElevenLabs (${r.tools} tools)` : `Sales assistant updated (${r.tools} tools)`);
      setAgent({ connected: true, syncedAt: new Date().toISOString() });
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      {!passwordSet && (
        <Link href="/setup#password" className="storage-warning" style={{ position: "static" }}>
          Your app has no password yet, so anyone who finds it could change your prices. Set one up →
        </Link>
      )}

      <div className="grid-2 wide-left">
        <section className="card">
          <div className="card-head">
            <h2>
              <Store size={17} style={{ display: "inline", verticalAlign: -3, marginRight: 6 }} />
              Your store
            </h2>
            <Status ok={s.enabled} on="Open" off="Closed" />
          </div>
          <div className="card-body stack">
            <div className="field">
              <span>Public link: share it, put it on your site, use it in ads</span>
              <div className="copy-field">
                <input className="input" readOnly value={storeUrl} aria-label="Store link" />
                <CopyButton text={storeUrl} />
                <a className="btn sm" href="/store" target="_blank" rel="noopener">
                  <ExternalLink size={14} /> Open
                </a>
              </div>
              <small>Visitors who aren't signed in also land here from your main address.</small>
            </div>
            <Switch checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} label="Store is open" hint="When closed, the store shows a short 'back soon' message and takes no orders." />
            <details className="fold">
              <summary>
                <span>
                  <b>Wording, currency and billing</b>
                  <small>Headline, assistant&apos;s name, {c.toUpperCase()}, yearly billing{s.annual ? " on" : " off"}</small>
                </span>
                <ChevronDown size={17} className="chev faint" aria-hidden />
              </summary>
              <div className="stack fold-body">
            <label className="field">
              <span>Headline</span>
              <input className="input" value={s.headline} onChange={(e) => setS({ ...s, headline: e.target.value })} maxLength={160} />
              <small>Wrap words in *asterisks* to highlight them.</small>
            </label>
            <label className="field">
              <span>Subheadline</span>
              <textarea className="textarea" rows={3} value={s.subheadline} onChange={(e) => setS({ ...s, subheadline: e.target.value })} maxLength={400} />
            </label>
            <div className="grid-2">
              <label className="field">
                <span>AI assistant's name</span>
                <input className="input" value={s.assistantName} onChange={(e) => setS({ ...s, assistantName: e.target.value })} maxLength={30} />
              </label>
              <label className="field">
                <span>Currency</span>
                <select className="select" value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value as StoreSettings["currency"] })}>
                  {CURRENCIES.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id.toUpperCase()} · {x.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <Switch checked={s.annual} onChange={(v) => setS({ ...s, annual: v })} label="Offer yearly billing" hint={`Yearly costs ${ANNUAL_MONTHS} months' price for 12: an easy yes for buyers, and cash up front for you.`} />
              <Switch checked={s.waiveSetupOnAnnual} onChange={(v) => setS({ ...s, waiveSetupOnAnnual: v })} label="Waive setup fees on yearly" disabled={!s.annual} />
              <Switch
                checked={s.showEngine}
                onChange={(v) => setS({ ...s, showEngine: v })}
                label="Say products are built on ElevenLabs"
                hint="Plain-text mention only, with a 'not affiliated' line in the footer. ElevenLabs' name and logos are its trademarks, so the store never uses them as your brand."
              />
            </div>
            <label className="field" style={{ maxWidth: 260 }}>
              <span>Extra call minutes ({c.toUpperCase()} per minute)</span>
              <input className="input" type="number" step="0.01" min="0" value={s.overagePerMinute} onChange={(e) => setS({ ...s, overagePerMinute: Number(e.target.value) })} />
              <small>Costs you about $0.10/minute all-in.</small>
            </label>
              </div>
            </details>
          </div>
        </section>

        <div className="stack" style={{ gap: 18 }}>
          <section className="card">
            <div className="card-head">
              <h2>
                <CreditCard size={17} style={{ display: "inline", verticalAlign: -3, marginRight: 6 }} />
                Payments
              </h2>
            </div>
            <div className="card-body stack" style={{ gap: 14 }}>
              <div className="stack" style={{ gap: 6 }}>
                <div className="row between">
                  <b>Stripe (cards, Apple Pay, Google Pay)</b>
                  <Status ok={i.stripe} on={i.stripeMode === "test" ? "Test mode" : "Live"} off="Not connected" />
                </div>
                {i.stripe ? (
                  <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                    <span className="faint small" style={{ flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}>
                      {webhooks.stripe
                        ? "Sales updates itself when clients pay, renew or cancel."
                        : webhooks.stripeError
                          ? `Rainmaker couldn't finish connecting to Stripe. Stripe said: ${webhooks.stripeError}`
                          : "Finishing the connection to Stripe by itself, within a minute of opening the app."}
                    </span>
                    <button className="btn sm" onClick={() => void connect("stripe")} disabled={busy === "stripe"}>
                      {busy === "stripe" ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} {webhooks.stripe ? "Reconnect" : "Connect now"}
                    </button>
                  </div>
                ) : (
                  <NeedsSetup what="payments">Not connected yet: your store takes buyers&apos; details instead of payment.</NeedsSetup>
                )}
                {i.stripe && i.stripeMode === "test" && (
                  <div className="tip neutral">
                    <span>
                      <b>Test mode.</b> Your store&apos;s checkout works with Stripe&apos;s test card (4242 4242 4242 4242, any future date, any three digits) and no real money moves. Test purchases show in Sales with a Test tag and are never
                      counted.{" "}
                      <Link href="/setup#payments" className="text-link">
                        How to take real payments
                      </Link>
                    </span>
                  </div>
                )}
              </div>
              <div className="stack" style={{ gap: 6 }}>
                <div className="row between">
                  <b>
                    <Wallet size={15} style={{ display: "inline", verticalAlign: -2 }} /> PayPal
                  </b>
                  <Status ok={i.paypal} on={i.paypalMode === "sandbox" ? "Sandbox" : "Live"} off="Not connected" />
                </div>
                {i.paypal ? (
                  <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                    <span className="faint small" style={{ flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}>
                      {webhooks.paypal ? "Sales updates itself when PayPal subscriptions start or cancel." : "Tap Connect now so PayPal subscriptions start and cancel in Sales by themselves."}
                    </span>
                    <button className="btn sm" onClick={() => void connect("paypal")} disabled={busy === "paypal"}>
                      {busy === "paypal" ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} {webhooks.paypal ? "Reconnect" : "Connect now"}
                    </button>
                  </div>
                ) : (
                  <span className="faint small">Optional: Stripe already takes cards, Apple Pay and Google Pay. To add PayPal as well, ask Rainmaker how.</span>
                )}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>
                <Bot size={17} style={{ display: "inline", verticalAlign: -3, marginRight: 6 }} />
                AI sales assistant
              </h2>
              {i.elevenlabs ? <Status ok={Boolean(agent?.connected)} on="Live" off={agent ? "Needs setup" : "Checking…"} /> : <Status ok={false} on="" off="Not connected" />}
            </div>
            <div className="card-body stack" style={{ gap: 10 }}>
              <p className="muted small" style={{ margin: 0 }}>
                A voice and chat assistant on your store. It explains every product from your live prices, shows products on screen, opens checkout and saves callback requests to your pipeline.
              </p>
              {i.elevenlabs ? (
                <>
                  <div className="faint small">
                    {agent?.connected ? `On your store${agent.name ? ` as ${agent.name}` : ""}` : agent?.reason ?? ""}
                    {agent?.syncedAt ? ` · updated ${new Date(agent.syncedAt).toLocaleDateString()}` : ""}
                  </div>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <button className="btn sm" onClick={() => void syncAgent()} disabled={busy === "agent"}>
                      {busy === "agent" ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} {agentId ? "Update the assistant" : "Create the assistant"}
                    </button>
                    {agentId && (
                      <a className="btn sm" href={`https://elevenlabs.io/app/agents/agents/${agentId}`} target="_blank" rel="noopener">
                        <ExternalLink size={14} /> Open in ElevenLabs
                      </a>
                    )}
                  </div>
                </>
              ) : (
                <NeedsSetup what="elevenlabs">It needs ElevenLabs connected.</NeedsSetup>
              )}
            </div>
          </section>
        </div>
      </div>

      <details className="card fold-card">
        <summary>
          <span>
            <b>Prices</b>
            <small>
              {rows.length} products · {changed ? `${changed} changed by you` : "all at the recommended prices"}
              {hiddenCount ? ` · ${hiddenCount} hidden` : ""} · average margin {avg}%
            </small>
          </span>
          <ChevronDown size={17} className="chev faint" aria-hidden />
        </summary>
        <div className="card-body">
          <p className="muted small" style={{ marginTop: 0 }}>
            Defaults are set for 70–99% gross margin from ElevenLabs' November 2026 rates (calls $0.08/min, voiceovers $0.08 per 1,000 characters, dubbing $0.50/min, transcription $0.20/hour) plus phone and Claude costs. Image and video need ElevenLabs Pro ($99/mo) or higher. Cost is what one customer costs you per month if they use everything included; most use less.
          </p>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Monthly ({c.toUpperCase()})</th>
                  <th className="num">Setup</th>
                  <th className="num">Your cost/mo</th>
                  <th className="num">Margin</th>
                  <th>On store</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {r.name} {r.kind === "plan" && <span className="badge brand">Plan</span>}
                      </div>
                      <div className="faint small">
                        <a href={`/store/${r.slug}`} target="_blank" rel="noopener" className="link-btn">
                          /store/{r.slug}
                        </a>
                      </div>
                    </td>
                    <td className="num">
                      <input
                        className="input price-input"
                        type="number"
                        min="1"
                        step="1"
                        value={r.price}
                        onChange={(e) => setPrice(r.id, "monthly", e.target.value === "" ? undefined : Number(e.target.value))}
                        aria-label={`${r.name} monthly price`}
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input price-input"
                        type="number"
                        min="0"
                        step="1"
                        value={r.setupFee}
                        onChange={(e) => setPrice(r.id, "setup", e.target.value === "" ? undefined : Number(e.target.value))}
                        aria-label={`${r.name} setup fee`}
                      />
                    </td>
                    <td className="num">{dollars(r.cost, { cents: true })}</td>
                    <td className={`num ${marginClass(r.m)}`}>{r.m}%</td>
                    <td>
                      <span className="switch">
                        <input type="checkbox" role="switch" checked={!r.hidden} onChange={(e) => setPrice(r.id, "hidden", !e.target.checked || undefined)} aria-label={`Show ${r.name} on the store`} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <div className="row" style={{ gap: 10, position: "sticky", bottom: 12, justifyContent: "flex-end" }}>
        <button className="btn primary" onClick={() => void save()} disabled={saving} style={{ boxShadow: "var(--shadow-2)" }}>
          {saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Save store and prices
        </button>
      </div>
    </div>
  );
}
