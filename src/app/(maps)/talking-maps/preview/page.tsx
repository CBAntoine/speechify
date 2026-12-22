import type { Metadata } from "next";
import PreviewMap from "@/components/tour/PreviewMap";

export const metadata: Metadata = { title: "Map preview", robots: { index: false } };

export default function PreviewPage() {
  return <PreviewMap />;
}
