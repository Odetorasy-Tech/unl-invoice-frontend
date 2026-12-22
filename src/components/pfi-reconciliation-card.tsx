// On a pro forma invoice (and the invoice it was converted into): its SEs and their reconciliation.
import { Link } from "wouter";
import { ArrowRightLeft } from "lucide-react";
import { usePfiReconciliation } from "@/api-client";
import { DetailCard } from "@/components/detail-ui";
import { ReconcileDocPanel } from "@/components/reconcile-doc";

export function PfiReconciliationCard({ invoiceId }: { invoiceId: number }) {
  const { data } = usePfiReconciliation(invoiceId);
  if (!data) return null;
  return (
    <DetailCard
      title="SE reconciliation (pro forma)"
      icon={<ArrowRightLeft className="h-4 w-4 text-muted-foreground" />}
      description={
        <>
          SEs issued against this pro forma, counted once invoiced.{" "}
          <Link href={`/reconcile?kind=PFI&id=${data.id}`} className="text-primary hover:underline">Open in Reconcile</Link>
        </>
      }
    >
      <ReconcileDocPanel view={data} compact />
    </DetailCard>
  );
}
