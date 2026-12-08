import "server-only";
import { alpacaReady, stockBars as alpacaBars, type Feed as AlpacaFeed } from "./alpaca";
import { BrokerError } from "./brokertypes";
import { eachFew, eodRows, tiingoReady } from "./tiingo";
import type { PriceBook } from "./types";

// Where the Trading lab's daily prices come from: Tiingo when its key is
// saved (it's open to any country), otherwise Alpaca's market data. Research
// and the paper bot's signals both read the funds' prices through here, so
// they always come from the same place.

/** Which source answered: Alpaca's every-exchange feed, its one-exchange (IEX) feed, or Tiingo. */
export type Feed = AlpacaFeed | "tiingo";

export type PriceSource = "tiingo" | "alpaca";

export function priceSource(): PriceSource | undefined {
  if (tiingoReady()) return "tiingo";
  if (alpacaReady()) return "alpaca";
  return undefined;
}

export const NO_PRICE_SOURCE = "Connect a price source first: Tiingo (free, open to any country) or an Alpaca paper account. The steps are in Setup.";

/** The source's name, for sentences. */
export function sourceName(source = priceSource()): string {
  return source === "alpaca" ? "Alpaca" : "Tiingo";
}

/**
 * Daily prices for funds, adjusted for splits and dividends, from `from` to the newest day there is. A fund the
 * source has never heard of is left out of the answer (whoever asked says so); anything else that goes wrong is an error.
 */
export async function stockBars(symbols: string[], from: string): Promise<{ book: PriceBook; feed: Feed }> {
  const source = priceSource();
  if (!source) throw new BrokerError("no_keys", NO_PRICE_SOURCE);
  if (source === "alpaca") return alpacaBars(symbols, from);
  const book: PriceBook = {};
  await eachFew([...new Set(symbols)], 4, async (symbol) => {
    let got: Awaited<ReturnType<typeof eodRows>>;
    try {
      got = await eodRows(symbol, from);
    } catch (err) {
      if (err instanceof BrokerError && err.code === "not_found") return;
      throw err;
    }
    if (!got.length) return;
    book[symbol] = { d: got.map((r) => r.day), o: got.map((r) => r.adj.o), h: got.map((r) => r.adj.h), l: got.map((r) => r.adj.l), c: got.map((r) => r.adj.c), v: got.map((r) => r.adj.v) };
  });
  return { book, feed: "tiingo" };
}
