// What the paper bot and a pretend account say to each other, whichever
// account it is: Alpaca's paper account (alpaca.ts) or the practice account
// the app keeps itself (practice.ts). No server imports, so it's unit tested.

export class BrokerError extends Error {
  status: number;
  /** no_keys, live_key, refused (the keys were turned away), not_allowed, busy, invalid, down */
  code: string;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = "BrokerError";
    this.code = code;
    this.status = status;
  }
}

export interface Account {
  equity: number;
  /** What it was worth at the last close. */
  lastEquity: number;
  cash: number;
  /** What it may buy right now, and what of that it may still hold overnight (the smaller of the broker's two figures). */
  buyingPower: number;
  /** 1: no borrowing. 2 or more: a margin account. */
  multiplier: number;
  status: string;
  blocked: boolean;
}

export interface Position {
  symbol: string;
  qty: number;
  avgEntry: number;
  price: number;
  value: number;
}

export interface Order {
  id: string;
  clientId: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  filledQty: number;
  filledPrice: number | null;
  /** new, accepted, filled, partially_filled, canceled, expired, rejected, … */
  status: string;
  type: string;
  tif: string;
  stopPrice: number | null;
  submittedAt?: string;
  filledAt?: string;
}

/** Over without filling. */
export const ORDER_DEAD = new Set(["canceled", "expired", "rejected", "done_for_day", "replaced"]);

export interface NewOrder {
  symbol: string;
  qty: number;
  side: "buy" | "sell";
  /** opg: at the next opening auction. day: now, or at the next open if the market's closed. gtc: until cancelled (stop orders). */
  tif: "opg" | "day" | "gtc";
  /** A stop order sells once the price falls to this. Left out: a market order. */
  stopPrice?: number;
  /** The same name always means the same order, so asking twice never places two. */
  clientId: string;
}

export interface Closed {
  symbol: string;
  /** The broker took the sale. */
  ok: boolean;
  /** What it said when it didn't. */
  why?: string;
}

/** One market day: its date, and its open and close in New York time ("09:30", "16:00"). */
export interface MarketDay {
  date: string;
  open: string;
  close: string;
}
