"use client";

import { useState } from "react";
import { Icon } from "../icons";

/** Text to copy, with a button that says when it worked. */
export default function CopyBox({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"" | "done" | "failed">("");
  const said = state === "done" ? "Copied" : state === "failed" ? "Select it instead" : "";
  return (
    <div className="copy">
      <code>{text}</code>
      <button
        type="button"
        className="kit-btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setState("done");
          } catch {
            setState("failed");
          }
          window.setTimeout(() => setState(""), 2500);
        }}
      >
        <Icon name={state === "done" ? "check" : "copy"} size={18} />
        {said || `Copy ${label}`}
      </button>
      {/* Beside the button, not in it: a status region inside would leave the button without a name. */}
      <span className="sr-only" role="status">
        {said}
      </span>
    </div>
  );
}
