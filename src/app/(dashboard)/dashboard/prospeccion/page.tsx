import { notFound } from "next/navigation";
import { ownerId } from "@/lib/sdr/auth";
import { connections } from "@/lib/sdr/oauth";
import { listProspects } from "@/lib/sdr/store";
import { demo } from "@/lib/sdr/review";
import { Review } from "./review";

export const dynamic = "force-dynamic";
export const metadata = { title: "Prospección de LTM | LinkedGrow", robots: { index: false } };
export default async function Prospeccion({
  searchParams,
}: {
  searchParams: Promise<{ cuenta?: string }>;
}) {
  const owner = await ownerId();
  if (!owner) notFound();
  const [records, accounts, fixtures, params] = await Promise.all([
    listProspects(owner),
    connections(owner),
    demo(),
    searchParams,
  ]);
  return (
    <Review initial={records} accounts={accounts} fixtures={fixtures} callbackResult={params.cuenta} />
  );
}
