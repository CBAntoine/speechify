import type { Metadata } from "next";
import { Divider, NotebookArt } from "@/components/art.tsx";
import { Footer, TopBar } from "@/components/chrome.tsx";
import { NotebookForm } from "@/components/NotebookForm.tsx";
import { isPlanId } from "@/lib/plans.ts";

export const metadata: Metadata = { title: "Santa's notebook" };

const PAYMENT_MESSAGES: Record<string, string> = {
  pending: "We couldn't confirm your payment yet. If you were charged, open the link in your receipt email or write to us and we'll sort it out.",
  invalid: "That payment link didn't look right. Please try again.",
  error: "Something went wrong confirming your payment. If you were charged, write to us and we'll sort it out.",
};

export default async function NotebookPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const plan = isPlanId(params.plan) ? params.plan : "single";
  const payment = typeof params.payment === "string" ? PAYMENT_MESSAGES[params.payment] : undefined;
  const cancelled = params.cancelled === "1";

  return (
    <div className="page">
      <TopBar />
      <main className="notebook">
        <header className="notebook-head">
          <NotebookArt className="book-art" />
          <h1>Santa&apos;s notebook</h1>
          <Divider />
          <p className="tagline">Little details make the story yours.</p>
        </header>
        {payment ? <p className="notice error">{payment}</p> : null}
        {cancelled ? <p className="notice">No problem. Your notebook is saved on this device whenever you&apos;re ready.</p> : null}
        <NotebookForm initialPlan={plan} />
      </main>
      <Footer />
    </div>
  );
}
