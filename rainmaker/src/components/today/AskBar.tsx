"use client";

import { Mic } from "lucide-react";
import { openCopilot } from "@/components/copilot/Copilot";

// Today's way in to everything: ask the copilot, by voice or text, instead
// of finding the right screen first.

export function AskBar() {
  return (
    <button type="button" className="ask-bar" onClick={openCopilot}>
      <span className="orb idle tone-sky" aria-hidden />
      <span className="ask-text">
        <b>Ask Rainmaker</b>
        <small>Say or type what you want, like &ldquo;find dentists in Calgary&rdquo; or &ldquo;write to my hot leads&rdquo;.</small>
      </span>
      <Mic size={19} aria-hidden className="faint" />
    </button>
  );
}
