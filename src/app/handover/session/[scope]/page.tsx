import { Ended } from "@/components/handover/ended";
import { Caregiver } from "@/components/handover/caregiver";
import { serveHandover } from "@/lib/handover/server";
import { InputError } from "@/lib/pets/input";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ scope: string }> }) {
  const { scope } = await params;
  const result = await serveHandover(scope).catch((error: unknown) => ({ unavailable: !(error instanceof InputError) }));
  if ("unavailable" in result) return <Ended unavailable={result.unavailable} />;
  return <Caregiver initial={result} scope={scope} key={scope} />;
}
