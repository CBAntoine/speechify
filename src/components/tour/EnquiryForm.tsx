"use client";

import { useState } from "react";
import { sendMessage } from "@/lib/send-message";

export default function EnquiryForm() {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  if (state === "done") return <p className="biz-form__done">{message}</p>;
  return (
    <form
      className="biz-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("sending");
        const r = await sendMessage(e.currentTarget);
        setMessage(r.message);
        setState(r.ok ? "done" : "error");
      }}
    >
      <label>
        Your name
        <input name="name" required maxLength={100} autoComplete="name" />
      </label>
      <label>
        Email
        <input name="email" type="email" required maxLength={200} autoComplete="email" />
      </label>
      <label className="biz-form__wide">
        The place you want mapped
        <input name="place" maxLength={200} placeholder="A festival, a tour, an old town…" />
      </label>
      <label className="biz-form__wide">
        What should visitors be able to ask it?
        <textarea name="message" required rows={4} maxLength={3000} />
      </label>
      <input name="website" className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <div className="biz-form__wide biz-form__send">
        <button type="submit" className="biz-btn" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send"}
        </button>
        {state === "error" && <p role="alert">{message}</p>}
      </div>
    </form>
  );
}
