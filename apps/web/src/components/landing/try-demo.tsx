"use client";

import { Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, isApiError } from "@/lib/api";
import { withWake } from "@/lib/server-wake";

/**
 * The guest demo: opens the sample quiz with this browser as the host, no account needed.
 * The server decides whether a demo may start (a few at a time, each closes after 15 minutes).
 */
export function TryDemo() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "starting" | "waking" | "opening">("idle");

  const start = async () => {
    setState("starting");
    try {
      const { code } = await withWake(
        () => api<{ code: string; endsAt: number }>("/demo/start", { method: "POST" }),
        { onWaiting: () => setState("waking") },
      );
      setState("opening");
      router.push(`/host/${encodeURIComponent(code)}?demo=1`);
    } catch (err) {
      setState("idle");
      toast.error(
        isApiError(err) && err.code === "RATE_LIMITED" ? "Demo is busy" : "Couldn't start the demo",
        { description: isApiError(err) ? err.message : "Please try again in a moment." },
      );
    }
  };

  const note =
    state === "waking"
      ? "Waking up the free server. This can take up to a minute."
      : state === "starting" || state === "opening"
        ? "Opening the control room…"
        : "Host the sample quiz on this screen, then join it from your phone or another tab.";

  return (
    <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5">
      <Button
        size="lg"
        variant="secondary"
        onClick={() => void start()}
        loading={state !== "idle"}
        className="h-12"
      >
        <Play className="h-4 w-4" aria-hidden /> Try a live demo
      </Button>
      <p className="max-w-sm text-body-sm text-fg-3" aria-live="polite">
        {note}
      </p>
    </div>
  );
}
