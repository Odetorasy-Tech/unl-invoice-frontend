import { useEffect, useRef } from "react";
import { useParams } from "wouter";
import {
  useGetInvoice,
  getGetInvoiceQueryKey,
  useListInvoiceDocuments,
  getListInvoiceDocumentsQueryKey,
  useListClients,
} from "@/api-client";
import { Button } from "@/components/ui/button";
import { InvoiceTemplate } from "@/components/InvoiceTemplate";
import { Printer } from "lucide-react";
import { useReactToPrint } from "react-to-print";

export default function InvoicePackagePrint() {
  const params = useParams();
  const id = Number(params.id);
  const printRef = useRef<HTMLDivElement>(null);

  const { data: invoice, isLoading: invoiceLoading } = useGetInvoice(id, {
    query: { enabled: !!id, queryKey: getGetInvoiceQueryKey(id) },
  });
  const { data: clientsResponse } = useListClients();
  const clients = Array.isArray(clientsResponse) ? clientsResponse : [];
  const clientCode = invoice
    ? clients.find((c) => c.id === invoice.clientId)?.code
    : undefined;

  const { data: documents = [], isLoading: docsLoading } =
    useListInvoiceDocuments(id, {
      query: { enabled: !!id, queryKey: getListInvoiceDocumentsQueryKey(id) },
    });

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: invoice
      ? `${invoice.invoiceNumber}_Package`
      : "Invoice_Package",
    pageStyle: `
      @page { size: A4; margin: 0mm; }
      body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    `,
  });

  const isLoading = invoiceLoading || docsLoading;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-orange-500 mx-auto mb-4" />
          <p className="text-gray-500">Loading package...</p>
        </div>
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-gray-700 text-lg font-semibold">Invoice not found.</p>
      </div>
    );
  }

  return (
    <div className="bg-gray-100 min-h-screen font-sans pb-20 pt-8">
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

      <div ref={printRef}>
        {/* Page 1: Invoice */}
        <div className="shadow-lg max-w-[210mm] min-h-[297mm] mx-auto bg-white print:shadow-none">
          <InvoiceTemplate invoice={invoice} />
        </div>

        {/* Subsequent pages: Supporting documents */}
        {documents.map((doc) => (
          <div
            key={doc.id}
            className="mt-8 max-w-[210mm] mx-auto bg-white shadow-lg print:shadow-none print:mt-0"
            style={{ pageBreakBefore: "always" }}
          >
            {doc.contentType === "application/pdf" ? (
              <embed
                src={`/api/storage${doc.objectPath}`}
                type="application/pdf"
                className="w-full"
                style={{ height: "297mm" }}
              />
            ) : (
              <div className="w-full min-h-[297mm] flex items-center justify-center p-4">
                <img
                  src={`/api/storage${doc.objectPath}`}
                  alt={doc.filename}
                  className="max-w-full max-h-[277mm] object-contain"
                />
              </div>
            )}
            <div className="print:hidden text-center text-xs text-gray-400 py-2 bg-gray-50">
              {doc.filename}
            </div>
          </div>
        ))}

        {documents.length === 0 && (
          <div className="print:hidden mt-4 text-center text-sm text-gray-500">
            No supporting documents attached. Only the invoice will print.
          </div>
        )}
      </div>
    </div>
  );
}
