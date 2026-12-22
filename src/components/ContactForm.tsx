"use client";

import { useState } from "react";
import { sendMessage } from "@/lib/send-message";

/** Corrections and questions about this site. */
export default function ContactForm() {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  if (state === "done") return <p>{message}</p>;
  return (
    <form
      className="form contact-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("sending");
        const r = await sendMessage(e.currentTarget);
        setMessage(r.message);
        setState(r.ok ? "done" : "error");
      }}
    >
      <input type="hidden" name="about" value="site" />
      <label>
        Your name
        <input name="name" required maxLength={100} autoComplete="name" />
      </label>
      <label>
        Email
        <input name="email" type="email" required maxLength={200} autoComplete="email" />
      </label>
      <label>
        Message
        <textarea name="message" required rows={4} maxLength={3000} placeholder="For a correction, add a link to your source." />
      </label>
      <input name="website" className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <button type="submit" className="btn btn--sunset" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Send"}
      </button>
      {state === "error" && (
        <p className="form__error" role="alert">
          {message}
        </p>
      )}
    </form>
  );
}
