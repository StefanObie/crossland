import Link from "next/link";

import type { Tab } from "@/lib/associations/tabs";
import { cn } from "@/lib/utils";

/** The tabs of an Association's or Organization's page. The first is the page
 * at its plain address. With only one there is nothing to choose. */
export function TabNav<Id extends string>({
  label,
  tabs,
  current,
  address,
}: {
  label: string;
  tabs: Tab<Id>[];
  current: Id;
  address: string;
}) {
  if (tabs.length < 2) return null;
  return (
    <nav className="flex flex-wrap gap-1 border-b" aria-label={label}>
      {tabs.map((tab, index) => (
        <Link
          key={tab.id}
          href={index === 0 ? address : `${address}?tab=${tab.id}`}
          aria-current={tab.id === current ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
            tab.id === current
              ? "border-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
