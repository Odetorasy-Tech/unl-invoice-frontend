// Print / view page for one document, drawn by the same PDF generator as Download and email.
// /invoices/:id/print, /invoices/:id/package (with supporting files), /location-invoices/:id/print
import { useParams } from "wouter";
import { Button } from "@/components/ui/button";
import { PdfPreview } from "@/components/pdf-preview";
import { buildDocumentPackage, buildDocumentPdf, type PackageKind } from "@/lib/document-packages";

export default function DocumentPrintPage({ kind, withSupporting = false }: { kind: PackageKind; withSupporting?: boolean }) {
  const params = useParams();
  const id = Number(params.id);
  const label = kind === "LOCATION_INVOICE" ? "Location invoice" : kind === "WCC" ? "WCC" : "Invoice";

  return (
    <div className="flex min-h-screen flex-col gap-3 bg-muted/40 p-3 sm:p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">{label}{withSupporting ? " with supporting documents" : ""}</h1>
        <Button variant="outline" onClick={() => window.close()}>Close</Button>
      </div>
      <PdfPreview
        title={`${label} ${id}`}
        deps={[kind, id, withSupporting]}
        className="h-[calc(100vh-8rem)]"
        render={async () =>
          withSupporting ? buildDocumentPackage(kind, id) : (await buildDocumentPdf(kind, id)).bytes
        }
      />
    </div>
  );
}
