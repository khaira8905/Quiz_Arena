import type { Metadata } from "next";
import { HostControlRoom } from "@/components/host/control-room";

export const metadata: Metadata = { title: "Control room", robots: { index: false } };

/** The host laptop. The audience's screen is /host/[code]/projector. */
export default async function HostPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  /** `?demo=1`: a guest demo, so errors point home rather than to the admin sign-in. */
  searchParams: Promise<{ demo?: string }>;
}) {
  const [{ code }, { demo }] = await Promise.all([params, searchParams]);
  return <HostControlRoom code={code.toUpperCase()} demo={demo === "1"} />;
}
