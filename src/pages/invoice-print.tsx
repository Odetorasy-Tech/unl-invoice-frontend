import { useRef } from "react";
import { useParams } from "wouter";
import {
  useGetInvoice,
  getGetInvoiceQueryKey,
  useListClients,
} from "@/api-client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InvoiceTemplate } from "@/components/InvoiceTemplate";
import { useReactToPrint } from "react-to-print";

export default function InvoicePrint() {
  const params = useParams();
  const id = Number(params.id);
  const printRef = useRef<HTMLDivElement>(null);

  const { data: invoice, isLoading } = useGetInvoice(id, {
    query: {
      enabled: !!id,
      queryKey: getGetInvoiceQueryKey(id),
    },
  });
  const { data: clientsResponse } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];
  const clientCode = invoice
    ? clients.find((c) => c.id === invoice.clientId)?.code
    : undefined;

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: invoice ? `Invoice_${invoice.invoiceNumber}` : "Invoice",
    pageStyle: `
      @page { size: A4; margin: 0mm; }
      body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    `,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-orange-500 mx-auto mb-4" />
          <p className="text-gray-500">Loading invoice...</p>
        </div>
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-700 text-lg font-semibold">
            Invoice not found.
          </p>
          <Button variant="link" onClick={() => window.close()}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gray-100 min-h-screen font-sans text-black pb-20 pt-8">
      <div className="print:hidden fixed top-4 right-4 z-50 flex gap-2">
        <Button
          onClick={() => window.close()}
          variant="outline"
          className="bg-white shadow-sm"
        >
          Close
        </Button>
        <Button
          onClick={() => handlePrint()}
          className="bg-orange-500 hover:bg-orange-600 text-white shadow-sm"
        >
          <Printer className="h-4 w-4 mr-2" />
          Print / Save PDF
        </Button>
      </div>

      <div
        ref={printRef}
        className="shadow-lg max-w-[210mm] min-h-[297mm] mx-auto bg-white"
      >
        <InvoiceTemplate invoice={invoice} />
      </div>
    </div>
  );
}
