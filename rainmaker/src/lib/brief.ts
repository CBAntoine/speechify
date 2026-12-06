// The few facts frequent checks need from the main document: is Gmail
// connected, is a newsletter waiting, what's switched on. It's saved beside
// the document on every write (lib/store.ts), so the mail check and the
// background check read about a kilobyte instead of every lead and draft.
// A hosted database counts every byte it sends against a monthly allowance,
// and these checks run all day and night.
// No server imports, so it's unit tested.

import { defaultMailSettings, type MailAccount, type MailSettings } from "./mail/types.ts";
import type { Db } from "./types.ts";

/** Raise this when the brief gains a field: one saved by older code is then worked out again. */
export const BRIEF_VERSION = 1;

export interface Brief {
  v: number;
  mail: {
    account?: MailAccount;
    settings: MailSettings;
    /** Newsletters scheduled or going out: the mail check has work to do for them. */
    newsletters: number;
    /** This app's address when Gmail was connected, for links in emails sent with nobody around. */
    siteUrl?: string;
  };
  autopilot: { enabled: boolean };
  /** The owner's time zone, as their browser gave it ("America/Toronto"). */
  timeZone?: string;
}

export function briefOf(db: Pick<Db, "mail" | "autopilot" | "profile">): Brief {
  const mail = db.mail;
  return {
    v: BRIEF_VERSION,
    mail: {
      account: mail?.account,
      settings: { ...defaultMailSettings(), ...(mail?.settings ?? {}) },
      newsletters: (mail?.broadcasts ?? []).filter((b) => b.status === "scheduled" || b.status === "sending").length,
      siteUrl: mail?.siteUrl,
    },
    autopilot: { enabled: Boolean(db.autopilot?.config?.enabled) },
    timeZone: db.profile?.timeZone || undefined,
  };
}

/** A saved brief this code can use as it is. */
export function briefUsable(b: unknown): b is Brief {
  return Boolean(b) && typeof b === "object" && (b as Brief).v === BRIEF_VERSION && typeof (b as Brief).mail === "object";
}
