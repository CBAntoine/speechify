"use client";

import { useState } from "react";
import { progress } from "@/lib/progress";

/** Copies a link that carries everything ticked off to another device, and says how it went. */
export function useMoveProgress() {
  const [note, setNote] = useState("");
  const copy = () =>
    void navigator.clipboard
      .writeText(progress.link(window.location.origin))
      .then(() => setNote("Link copied. Open it on your other device."))
      .catch(() => setNote("Your browser blocked copying."));
  return { copy, note };
}
