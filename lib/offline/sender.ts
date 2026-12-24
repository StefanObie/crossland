const RETRY_MS = 5000;

/**
 * Runs `work` one at a time. A call made while it runs makes it run once more,
 * so nothing stored in the meantime is missed. Resolves when all of it is done.
 */
export function oneAtATime(work: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;

  async function run(): Promise<void> {
    try {
      while (again) {
        again = false;
        await work();
      }
    } finally {
      running = null;
    }
  }

  return () => {
    again = true;
    running ??= run();
    return running;
  };
}

/**
 * Decides when the phone sends: when asked to, which the store does after every
 * change, opening a Race's Captures included. While a Capture screen is open it
 * also sends every few seconds, when the signal returns and when the screen
 * comes back into view. Each of `sends` sends everything of its kind that the
 * phone still holds, and none waits for another.
 */
export function createSender(sends: () => (() => Promise<void>)[]) {
  let openScreens = 0;
  let stop = () => {};

  function sendNow(): void {
    for (const send of sends()) void send();
  }

  function start(): void {
    const interval = setInterval(sendNow, RETRY_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") sendNow();
    };
    window.addEventListener("online", sendNow);
    document.addEventListener("visibilitychange", onVisibility);
    stop = () => {
      clearInterval(interval);
      window.removeEventListener("online", sendNow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  /** Keeps sending until every screen that asked has called what it got. */
  function keepSending(): () => void {
    if (openScreens === 0) start();
    openScreens += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      openScreens -= 1;
      if (openScreens === 0) stop();
    };
  }

  return { sendNow, keepSending };
}

export type Sender = ReturnType<typeof createSender>;
