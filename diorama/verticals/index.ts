// Verticals: one plain object per kind of business. The vertical shapes the CRM's
// words and pipeline, the 3D scene, the voice agent, the landing page and the demo day.
// To add one: copy a file in this folder, edit the values, and add it to `verticals` below.

import { dental } from './dental.ts';
import { pressureWashing } from './pressure-washing.ts';
import { contractor } from './contractor.ts';

export const verticals: Record<string, Vertical> = {
  [dental.id]: dental,
  [pressureWashing.id]: pressureWashing,
  [contractor.id]: contractor,
};

// What gets copied into orgs.config when an org is created. The org can edit its copy.
// The demo day and marketing copy stay in the file; they aren't per-org settings.
export function configFor(v: Vertical): OrgConfig {
  const { demo: _demo, marketing: _marketing, ...config } = v;
  return config;
}

export type OrgConfig = Omit<Vertical, 'demo' | 'marketing'>;

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type CallOutcome = 'booked' | 'lead' | 'message' | 'faq' | 'spam' | 'transferred' | 'other';

export type Vertical = {
  id: string; // stored in orgs.vertical and used in URLs, so lowercase with dashes
  label: string;
  // The words the UI uses everywhere instead of "contact" and "deal".
  terms: { contact: string; contacts: string; deal: string; deals: string };
  // Board columns, in order. The agent's request_booking puts deals in the stage with
  // id 'requested'; create_lead puts them in the first stage.
  stages: { id: string; label: string }[];
  // Extra fields on a contact, stored in contacts.custom.
  fields: { key: string; label: string; type: 'text' | 'number' | 'date' | 'boolean' }[];
  // minutes is how long the bookable visit takes. Prices are demo values the org replaces.
  services: { id: string; name: string; minutes: number; price_cents: number }[];
  // Local opening hours per weekday, 24h "HH:MM". null means closed.
  hours: Record<Weekday, { open: string; close: string } | null>;
  scene: {
    layout: 'stations' | 'map' | 'street';
    stations: number; // chairs or bays (stations), vans (map), unused (street)
    stationLabel: string; // what one station is called: "Operatory", "Crew"
    mapSize?: number; // map layout only: width of the square service area, in scene units
    colors: { background: string; floor: string; accent: string; token: string; glow: string };
    props: string[]; // decorations the layout draws from primitives
    // One button and explainer card per area. Every vertical has a 'front_desk' area,
    // which lights up when a call comes in.
    areas: { id: string; label: string; bullets: string[] }[];
  };
  agent: {
    // ElevenLabs dynamic variables use {{double_braces}}.
    firstMessage: string;
    // The vertical's part of the system prompt. Phase 3 adds the shared rules and the
    // org's name, hours, services and FAQs around it.
    prompt: string;
    faqs: { q: string; a: string }[]; // starting FAQs the org edits in Settings
    dataCollection: { id: string; description: string }[]; // filled in on every call
    actions: ('get_availability' | 'request_booking' | 'create_lead' | 'take_message' | 'transfer_to_number' | 'end_call')[];
  };
  marketing: { headline: string; painLine: string; demoBusinessName: string };
  demo: Demo;
};

// A realistic day, used by the seed script and the marketing previews.
// Times are local to the org. day: 0 is today, -1 yesterday, 1 tomorrow. ago: minutes before now.
// Contacts are referenced by name. A call with outcome 'booked' links its booking
// request to the caller's first deal in the list.
export type Demo = {
  contacts: {
    name: string;
    phone: string; // fictional 555-01xx numbers
    email?: string;
    address?: string;
    tags?: string[];
    custom?: Record<string, string | number | boolean>;
  }[];
  deals: {
    contact: string;
    service: string;
    stage: string;
    day?: number;
    time?: string; // with day: the scheduled start
    station?: number;
    status?: 'requested' | 'confirmed' | 'cancelled'; // default: confirmed if scheduled, else requested
    title?: string; // default: the service name
    value_cents?: number; // default: the service price
    after?: string; // stage to use instead once the visit has ended (e.g. 'booked' becomes 'seen')
    moved?: { from: string; ago: number }; // adds a stage_change activity
  }[];
  calls: {
    contact?: string; // omit for unknown callers
    from?: string; // caller id for unknown callers
    ago: number;
    secs: number;
    outcome: CallOutcome;
    summary: string;
    reason: string;
    service?: string;
    urgency: 'low' | 'normal' | 'urgent';
    preferred_time?: string;
    postal_code?: string;
    message?: string; // outcome 'message': what to pass on
    callback?: string; // outcome 'message': when to call back
    transcript: ['agent' | 'user', string][];
  }[];
  notes: { contact: string; ago: number; text: string }[];
};
