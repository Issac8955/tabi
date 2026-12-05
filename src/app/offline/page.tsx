import type { Metadata } from "next";
import { OfflineViewer } from "@/components/pwa/offline-viewer";

export const metadata: Metadata = {
  title: "離線檢視",
};

export default function OfflinePage() {
  return <OfflineViewer />;
}
