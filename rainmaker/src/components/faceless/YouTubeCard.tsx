"use client";

import { useState } from "react";
import { ChevronDown, LoaderCircle, MonitorPlay, Unplug } from "lucide-react";
import { api, useToast } from "@/components/client";
import { NeedsSetup } from "@/components/NeedsSetup";
import { Switch } from "@/components/ui";
import type { YouTubePrivacy } from "@/lib/types";
import { connectHref, PRIVACY, PRIVACY_IDS, type YouTubeView } from "@/lib/youtube/plan";

// The YouTube connection, on the Videos tab: which channel finished videos
// post to, connecting and disconnecting it, and the two settings every post
// uses (who can see it, and "made for kids").

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function YouTubeCard({ yt, onYt }: { yt: YouTubeView; onYt: (v: YouTubeView) => void }) {
  const toast = useToast();
  const working = Boolean(yt.channel) && !yt.error;
  const [open, setOpen] = useState(!working);
  const [busy, setBusy] = useState<"" | "option" | "disconnect">("");

  async function option(p: { privacy?: YouTubePrivacy; madeForKids?: boolean }) {
    setBusy("option");
    try {
      onYt(await api<YouTubeView>("/api/youtube", { method: "PATCH", json: p }));
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function disconnect() {
    if (!window.confirm(`Disconnect ${yt.channel?.title ?? "YouTube"}? Videos already posted stay on YouTube, and you can connect again any time.`)) return;
    setBusy("disconnect");
    try {
      onYt(await api<YouTubeView>("/api/youtube", { method: "DELETE" }));
      toast("YouTube is disconnected.");
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
    }
  }

  return (
    <details className="card fold-card" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span>
          <b>YouTube</b>
          <small>
            {working
              ? `Posting to ${yt.channel!.title} as ${PRIVACY[yt.privacy].label}.`
              : yt.channel
                ? "Needs connecting again."
                : yt.keys
                  ? "Not connected yet. Connect your channel and finished videos post from here with one tap."
                  : "Not set up yet: a one-time Google setup, free, about 10 minutes."}
          </small>
        </span>
        <ChevronDown size={17} className="chev faint" aria-hidden />
      </summary>
      <div className="card-body stack" style={{ gap: 14 }}>
        {yt.channel ? (
          <>
            <span className="small">
              Finished videos post to <b>{yt.channel.title}</b>
              {yt.channel.handle ? ` (${yt.channel.handle})` : ""}. Rainmaker only adds the videos you post from here and reads the channel&apos;s name.
            </span>
            {yt.error && (
              <div className="fwarn" role="alert">
                <span className="small">Google stopped accepting the connection: {yt.error}</span>
                <a className="btn sm" href={connectHref()}>
                  <MonitorPlay size={14} /> Connect YouTube again
                </a>
              </div>
            )}
            <div className="field">
              <span>Who can see new videos</span>
              <div className="seg wrap" role="group" aria-label="Who can see new videos">
                {PRIVACY_IDS.map((p) => (
                  <button key={p} type="button" aria-pressed={yt.privacy === p} disabled={busy !== ""} onClick={() => yt.privacy !== p && void option({ privacy: p })}>
                    {PRIVACY[p].label}
                  </button>
                ))}
              </div>
              <small>{PRIVACY[yt.privacy].hint}</small>
            </div>
            <Switch
              checked={yt.madeForKids}
              onChange={(on) => void option({ madeForKids: on })}
              disabled={busy !== ""}
              label="Made for kids"
              hint="Only for videos made for children. YouTube turns off comments and personalised ads on those."
            />
            <div className="row wrap" style={{ gap: 6 }}>
              <button type="button" className="btn sm ghost" onClick={() => void disconnect()} disabled={busy !== ""}>
                {busy === "disconnect" ? <LoaderCircle size={14} className="spin" /> : <Unplug size={14} />} Disconnect
              </button>
            </div>
          </>
        ) : yt.keys ? (
          <>
            <span className="small">Connect your channel once. After that, a finished video posts from its page with one tap, and the daily video waits for your OK.</span>
            <div className="row wrap" style={{ gap: 6 }}>
              <a className="btn primary" href={connectHref()}>
                <MonitorPlay size={15} /> Connect YouTube
              </a>
            </div>
            <span className="faint small">Google asks which account and channel. Tick every box it shows, then tap Allow. Rainmaker only adds the videos you post from here and reads the channel&apos;s name.</span>
          </>
        ) : (
          <NeedsSetup what="youtube" block>
            Posting straight to YouTube needs a one-time Google setup: free, about 10 minutes. Until then, save each video and upload it by hand.
          </NeedsSetup>
        )}
      </div>
    </details>
  );
}
