// What clients still owe, with ageing: everything not yet knocked off on Receive Payment.
import { PendingPayments } from "@/pages/postings";

export default function UnpaidPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-heading font-semibold">Still <span className="font-accent text-primary">unpaid</span></h1>
        <p className="text-sm text-muted-foreground">Everything not yet knocked off on Receive Payment, oldest first by age.</p>
      </div>
      <PendingPayments />
    </div>
  );
}
