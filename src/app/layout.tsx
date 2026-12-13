import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Shell } from "@/components/app/shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smart Roster - Workforce Intelligence",
  description:
    "Monthly roster generation, conflict detection and coverage intelligence for a multi-brand CX operation.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* The shell reads the planning month from the URL, which needs a boundary. */}
        <Suspense fallback={null}>
          <Shell>{children}</Shell>
        </Suspense>
      </body>
    </html>
  );
}
