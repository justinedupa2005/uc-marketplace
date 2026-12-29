import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";

import { AuthNoticeToast } from "@/components/auth-notice-toast";
import { NavigationBlockerProvider } from "@/components/navigation-blocker";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "UC Marketplace",
  icons: { icon: "/assets/app/brand.svg" },
  description: "A campus marketplace for verified UC Main students.",
  robots: process.env.APP_ENV === "production" ? undefined : { index: false, follow: false, noarchive: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <NavigationBlockerProvider>
          <Suspense fallback={null}>
            <AuthNoticeToast />
          </Suspense>
          {children}
        </NavigationBlockerProvider>
      </body>
    </html>
  );
}
