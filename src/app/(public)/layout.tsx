import Link from "next/link";
import type { ReactNode } from "react";

import { CookieNotice } from "@/components/cookie-notice";

const links = [
  ["Privacy", "/policies#privacy"],
  ["Cookies", "/policies#cookies"],
  ["Terms", "/policies#terms"],
  ["Refunds", "/policies#refunds"],
  ["Contact", "/policies#contact"],
] as const;

export default function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <CookieNotice />
      {children}
      <footer className="border-t border-[#c4c5d5] bg-white px-5 py-6 text-sm text-[#444653]">
        <nav aria-label="Policies and contact" className="mx-auto flex max-w-7xl flex-wrap justify-center gap-x-6 gap-y-3">
          {links.map(([label, href]) => (
            <Link key={href} href={href} className="underline-offset-4 hover:underline">{label}</Link>
          ))}
        </nav>
      </footer>
    </>
  );
}
