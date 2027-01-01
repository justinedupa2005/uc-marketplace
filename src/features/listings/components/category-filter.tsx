import { NavigationLink as Link } from "@/components/navigation-blocker";

import {
  buildMarketplaceHref,
  type MarketplaceUrlValues,
} from "@/features/listings/search-params";
import type { MarketplaceCategory } from "@/features/listings/types";

export function CategoryFilter({
  categories,
  values,
}: {
  categories: MarketplaceCategory[];
  values: MarketplaceUrlValues;
}) {
  const options: Array<MarketplaceCategory | null> = [null, ...categories];

  return (
    <nav aria-label="Marketplace categories" className="-mx-1 overflow-x-auto py-1 md:overflow-visible">
      <div className="flex w-max gap-2 px-1 md:w-full md:flex-wrap">
        {options.map((category) => {
          const slug = category?.slug;
          const selected = slug === values.category;

          return (
            <Link
              key={category?.id ?? "all"}
              prefetch={false}
              href={buildMarketplaceHref(values, {
                category: slug ?? null,
              })}
              aria-current={selected ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0038a8] ${
                selected
                  ? "border-[#0038a8] bg-[#0038a8] text-white"
                  : "border-[#c4c5d5] bg-white text-[#0038a8] hover:bg-[#edf2ff]"
              }`}
            >
              {category?.name ?? "All Items"}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
