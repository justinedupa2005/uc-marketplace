"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";

import { NavigationLink as Link } from "@/components/navigation-blocker";

type NavigationItem = "home" | "messages" | "sell" | "favorites" | "profile";

type MobileNavigationProps = {
  active?: NavigationItem;
  compact?: boolean;
};

const items: Array<{
  href: string;
  id: NavigationItem;
  label: string;
  icon: string;
  activeIcon?: string;
}> = [
  { href: "/marketplace", id: "home", label: "Home", icon: "nav-home.svg" },
  {
    href: "/messages",
    id: "messages",
    label: "Messages",
    icon: "nav-messages.svg",
  },
  {
    href: "/sell",
    id: "sell",
    label: "Sell",
    icon: "nav-sell.svg",
    activeIcon: "nav-sell-active.svg",
  },
  {
    href: "/favorites",
    id: "favorites",
    label: "Favorites",
    icon: "nav-favorites.svg",
    activeIcon: "nav-favorites-active.svg",
  },
  {
    href: "/profile",
    id: "profile",
    label: "Profile",
    icon: "nav-profile.svg",
    activeIcon: "nav-profile-active.svg",
  },
];

export function MobileNavigation({
  active,
  compact = false,
}: MobileNavigationProps) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-[#c4c5d5] bg-white px-3 py-1 md:hidden"
    >
      <ul className="mx-auto flex max-w-md items-stretch justify-between">
        {items.map((item) => {
          const isCurrentPath =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          const isActive = active ? item.id === active : isCurrentPath;

          return (
            <li key={item.href} className="flex min-w-0 flex-1 justify-center">
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                aria-label={compact ? item.label : undefined}
                className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center rounded-xl py-1 text-[0.75rem] min-[375px]:text-xs font-medium ${
                  isActive ? "bg-[#feb71a]/20 text-[#002576]" : "text-[#444653]"
                }`}
              >
                <span className="flex size-6 items-center justify-center">
                  <Image
                    src={`/assets/app/${isActive && item.activeIcon ? item.activeIcon : item.icon}`}
                    alt=""
                    width={20}
                    height={20}
                    aria-hidden="true"
                    className="max-h-6 max-w-6"
                  />
                </span>
                {!compact && <span className="mt-0.5 leading-4">{item.label}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
