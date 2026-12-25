"use client";

import { useEffect, useState } from "react";

import { offlineStore } from "@/lib/offline/app-store";

/**
 * How much on this phone the server doesn't have yet, from any heat, e.g.
 * "3 not sent yet". Both Capture screens show it under the Finished count.
 */
export function UnsentCount() {
  const [count, setCount] = useState(0);
  useEffect(() => offlineStore.watchUnsent(setCount), []);

  // Always there, because a screen reader only announces text that appears
  // inside a status it already knows.
  return (
    <p
      role="status"
      className="text-sm font-medium tabular-nums text-amber-600 dark:text-amber-500"
    >
      {count > 0 && `${count} not sent yet`}
    </p>
  );
}
