import type { Metadata } from "next";
import { TopBar } from "@/components/chrome.tsx";
import { SantaCallScreen } from "@/components/SantaCall.tsx";

export const metadata: Metadata = { title: "Santa's Workshop", robots: { index: false } };

export default async function CallPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return (
    <div className="page">
      <TopBar />
      <main>
        <SantaCallScreen welcome={params.welcome === "1"} />
      </main>
    </div>
  );
}
