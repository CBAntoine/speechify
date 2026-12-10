import Link from "next/link";
import { existsSync } from "node:fs";
import path from "node:path";
import { Divider, HollySprig, VillageScene } from "@/components/art.tsx";
import { Footer, TopBar } from "@/components/chrome.tsx";
import { SampleButton } from "@/components/SampleButton.tsx";
import { PLANS, formatPrice } from "@/lib/plans.ts";

export default function BookPage() {
  const hasSample = existsSync(path.join(process.cwd(), "public", "sample.mp3"));
  const single = PLANS.single;
  const family = PLANS.family;

  return (
    <div className="page">
      <TopBar />
      <main>
        <section className="hero" aria-label="North Pole Calling">
          <VillageScene className="hero-art" />
          <div className="snow" aria-hidden="true" />
          <div className="hero-fade" />
        </section>

        <section className="book">
          <h1>
            The North Pole
            <br />
            is calling.
          </h1>
          <Divider />
          <p className="tagline">A personal Santa story, made for your family.</p>

          <div className="price-card">
            <HollySprig className="holly-l" />
            <HollySprig className="holly-r" flip />
            <h2>{single.name}</h2>
            <span className="price">{formatPrice(single.priceCents)}</span>
            <p className="price-sub">
              or the <Link href="/notebook?plan=family">family pack: {family.calls} calls for {formatPrice(family.priceCents)}</Link>
            </p>
          </div>

          <Link href="/notebook" className="btn btn-primary">
            Plan your call <span className="arrow">→</span>
          </Link>
          <SampleButton hasAudio={hasSample} />
          <p className="fineprint">AI-powered Santa experience · Parent setup required</p>
        </section>

        <section className="section section-alt" id="how">
          <h2>How it works</h2>
          <ol className="steps">
            <li className="card">
              <span className="step-num">1</span>
              <div>
                <h3>Book</h3>
                <p>Pick a single call or the family pack. Your pass works in this browser for 45 days, so you can call whenever the moment is right.</p>
              </div>
            </li>
            <li className="card">
              <span className="step-num">2</span>
              <div>
                <h3>Fill in Santa&apos;s notebook</h3>
                <p>
                  Your child&apos;s nickname, their age and one thing they did this year that made you proud. Then choose an adventure: the Toy Workshop,
                  the Reindeer Barn or the Sleigh Hangar.
                </p>
              </div>
            </li>
            <li className="card">
              <span className="step-num">3</span>
              <div>
                <h3>Santa calls</h3>
                <p>
                  Hand over the phone. Santa greets your child by name, tells them the elves noticed their kindness, takes them on a five-minute North
                  Pole adventure and gives them a little elf mission for the week.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <section className="section" id="safety">
          <h2>Made for parents</h2>
          <ul className="checklist">
            <li>
              <span>
                <strong>You&apos;re in charge.</strong> Only a parent or guardian can set up a call, and you can end it at any moment.
              </span>
            </li>
            <li>
              <span>
                <strong>No promises about presents.</strong> Santa writes wishes in his big book for the elves, but never promises a gift. What&apos;s under the
                tree stays your call.
              </span>
            </li>
            <li>
              <span>
                <strong>A Kindness Book, not a naughty list.</strong> No threats, no coal, nothing scary. Just warmth, giggles and a little magic.
              </span>
            </li>
            <li>
              <span>
                <strong>No personal questions.</strong> Santa never asks for addresses, last names or schools, and won&apos;t repeat them if your child shares
                them.
              </span>
            </li>
            <li>
              <span>
                <strong>Honest about AI.</strong> Santa is an AI voice. You choose how he answers if your child asks whether he&apos;s a computer: with gentle
                magic, or plainly.
              </span>
            </li>
            <li>
              <span>
                <strong>Private by design.</strong> The notebook stays on your device until the call starts. Voices aren&apos;t recorded, and call transcripts
                are deleted within 7 days. <Link href="/privacy">Read the privacy policy.</Link>
              </span>
            </li>
            <li>
              <span>
                <strong>English or French.</strong> Santa speaks both, and switches if your child does. Le Père Noël parle français!
              </span>
            </li>
          </ul>
        </section>

        <section className="section section-alt" id="pricing">
          <h2>Pick your call</h2>
          <div className="plans">
            {[single, family].map((p) => (
              <Link key={p.id} href={`/notebook?plan=${p.id}`} className={`card plan ${p.id === "family" ? "featured" : ""}`}>
                <div className="plan-head">
                  <h3>{p.short}</h3>
                  <span className="amount">{formatPrice(p.priceCents)}</span>
                </div>
                <p>{p.blurb}</p>
                <span className="go">Plan this call →</span>
              </Link>
            ))}
          </div>
          <p className="price-sub" style={{ textAlign: "center" }}>
            Prices in Canadian dollars. If a call doesn&apos;t work, we&apos;ll make it right or refund you.
          </p>
        </section>

        <section className="section" id="faq">
          <h2>Questions from parents</h2>
          <div className="faq">
            <details className="card">
              <summary>Is it a real person?</summary>
              <p>
                No. Santa is an AI voice built with ElevenLabs, guided by a long list of child-safety rules and a whole book of North Pole lore. That&apos;s
                how he can be cheerful, patient and available at bedtime on Christmas Eve.
              </p>
            </details>
            <details className="card">
              <summary>What ages is it for?</summary>
              <p>Children from about 3 to 9 love it most. Santa adapts how he talks to the age range you choose.</p>
            </details>
            <details className="card">
              <summary>What do I need?</summary>
              <p>
                A phone, tablet or computer with a microphone and an up-to-date browser (Safari, Chrome or Edge). Allow the microphone when asked. A quiet
                room and a turned-up volume help a lot.
              </p>
            </details>
            <details className="card">
              <summary>Should I stay nearby?</summary>
              <p>Yes, please. Stay in the room. It&apos;s more fun together, and you can end the call any time with the big red button.</p>
            </details>
            <details className="card">
              <summary>What if the call drops?</summary>
              <p>If the line cuts out in the first minute and a half, that call is given back to you once, so you can simply ring again.</p>
            </details>
            <details className="card">
              <summary>Do you record my child?</summary>
              <p>
                No audio is kept. A text transcript is held by our voice provider for up to 7 days so we can check calls are safe, and is then deleted.
                The notebook details you type stay on your own device.
              </p>
            </details>
            <details className="card">
              <summary>Can Santa call my phone instead?</summary>
              <p>Not yet. Calls happen right here in your browser. A &quot;Santa rings your phone&quot; option is on the elves&apos; workbench.</p>
            </details>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
