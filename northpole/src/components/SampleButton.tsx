"use client";

import { useRef, useState } from "react";

const SAMPLE_LINES = [
  "Ho ho ho! Merry Christmas! This is Santa Claus, calling all the way from the North Pole. Is that really Sam on the line?",
  "Well now, Sam, the elves told me something wonderful. When your friend fell down on the playground, you were the very first to help. My Kindness Book glowed so brightly, Mrs. Claus needed her sunglasses!",
  "Now, I need a brave helper in the Reindeer Barn. Little Clover wants to try her very first flight. Can you count down from five with me?",
];

/** "Hear a sample": plays a short recording of Santa if there is one, otherwise shows the opening of a call. */
export function SampleButton({ hasAudio }: { hasAudio: boolean }) {
  const [open, setOpen] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);

  return (
    <div style={{ display: "grid", gap: "0.6rem", justifyItems: "center" }}>
      <button
        type="button"
        className="btn-link"
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && hasAudio) requestAnimationFrame(() => audio.current?.play().catch(() => {}));
          if (!next) audio.current?.pause();
        }}
      >
        {open ? "Hide the sample" : "Hear a sample"}
      </button>
      {open ? (
        <div className="card sample-box">
          {hasAudio ? (
            <audio ref={audio} src="/sample.mp3" controls preload="none">
              Your browser can&apos;t play this sample.
            </audio>
          ) : null}
          {SAMPLE_LINES.map((line) => (
            <p key={line} className="sample-line">
              “{line}”
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
