import "server-only";
import * as alpaca from "./alpaca";
import type { Account, Closed, MarketDay, NewOrder, Order, Position } from "./brokertypes";
import { marketCalendar } from "./nyse";
import * as practice from "./practice";
import { tiingoReady } from "./tiingo";

export { BrokerError, ORDER_DEAD, type Account, type Closed, type MarketDay, type NewOrder, type Order, type Position } from "./brokertypes";

// The one switch between the two pretend accounts the paper bot can trade:
//  - Alpaca's paper account, when its keys are saved;
//  - otherwise the practice account the app keeps itself (practice.ts),
//    which fills orders from Tiingo's prices. Alpaca doesn't take everyone
//    (Canada, for one), and this works wherever the owner lives.
// Both are pretend money. Neither has a way to real money.

export type AccountKind = "alpaca" | "practice";

export function accountKind(): AccountKind {
  return alpaca.alpacaReady() ? "alpaca" : "practice";
}

export const LIVE_KEY = "These are keys for a real-money Alpaca account. The paper bot only works with pretend money: replace them with a paper account's keys, or delete both to use the practice account instead. Setup has the steps.";

/** What keeps the account from working, in words, or undefined when it can. */
export function accountProblem(): string | undefined {
  if (accountKind() === "alpaca") return alpaca.alpacaLiveKey() ? LIVE_KEY : undefined;
  return tiingoReady() ? undefined : practice.NO_PRICES;
}

export function accountReady(): boolean {
  return !accountProblem();
}

/** Who did it, for sentences: "Alpaca" or "the practice account". */
export function accountName(): string {
  return accountKind() === "alpaca" ? "Alpaca" : "the practice account";
}

const isAlpaca = () => accountKind() === "alpaca";

export async function getAccount(): Promise<Account> {
  return isAlpaca() ? alpaca.getAccount() : practice.practiceAccount();
}

export async function getPositions(): Promise<Position[]> {
  return isAlpaca() ? alpaca.getPositions() : practice.practicePositions();
}

export async function getOpenOrders(): Promise<Order[]> {
  return isAlpaca() ? alpaca.getOpenOrders() : practice.practiceOpenOrders();
}

export async function getOrderByClientId(clientId: string): Promise<Order | undefined> {
  return isAlpaca() ? alpaca.getOrderByClientId(clientId) : practice.practiceOrder(clientId);
}

/** Places an order, or hands back the one already placed under the same name. */
export async function placeOrder(o: NewOrder): Promise<Order> {
  return isAlpaca() ? alpaca.placeOrder(o) : practice.practicePlace(o);
}

/** cancelled: it's off. gone: the account doesn't know it. over: it could no longer be cancelled (a filled order answers that too). */
export async function cancelOrder(id: string): Promise<"cancelled" | "gone" | "over"> {
  return isAlpaca() ? alpaca.cancelOrder(id) : practice.practiceCancel(id);
}

/** Sells everything, cancelling every open order first. Says, fund by fund, whether each sale was taken. */
export async function closeEverything(): Promise<Closed[]> {
  return isAlpaca() ? alpaca.closeEverything() : practice.practiceSellAll();
}

/** The days the market is open between two dates, inclusive. The practice account reads the exchange's own rules. */
export async function getCalendar(from: string, to: string): Promise<MarketDay[]> {
  return isAlpaca() ? alpaca.getCalendar(from, to) : marketCalendar(from, to);
}
