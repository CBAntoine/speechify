import type { Metadata } from "next";
import { Suspense } from "react";
import { FacelessStudio } from "@/components/faceless/FacelessStudio";
import { PageHead } from "@/components/ui";
import { integrations } from "@/lib/config";
import { DEFAULT_VOICEOVER_VOICE } from "@/lib/elevenlabs/client";
import { dailyView } from "@/lib/faceless/daily";
import { pexelsEnabled } from "@/lib/faceless/stock";
import { readDb } from "@/lib/store";
import { clipRateNow, xaiEnabled } from "@/lib/xai/video";
import { youtubeView } from "@/lib/youtube/post";
import { aiStatus } from "@/lib/brain";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Faceless videos" };

export default async function FacelessPage() {
  const db = await readDb();
  const i = integrations();
  const [ai, daily] = await Promise.all([aiStatus(), dailyView(db)]);
  return (
    <div className="page">
      <PageHead title="Faceless videos" sub="Study a video that's working, then make your own in its style: an original script, a voice, animated clips or pictures, and captions, posted to your YouTube channel or saved as an MP4. Or have one made for you every morning." />
      <Suspense>
        <FacelessStudio
          formats={db.faceless?.formats ?? []}
          videos={db.faceless?.videos ?? []}
          ready={{ ai: ai.writes, brain: ai.brain, use: ai.use, voice: i.elevenlabs, stock: pexelsEnabled(), grok: xaiEnabled(), clipRate: clipRateNow() }}
          defaultVoice={DEFAULT_VOICEOVER_VOICE}
          youtube={youtubeView(db)}
          daily={daily}
        />
      </Suspense>
    </div>
  );
}
