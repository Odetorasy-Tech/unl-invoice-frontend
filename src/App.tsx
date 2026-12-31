import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, Suspense, lazy, type ReactNode } from "react";
import { FeedbackDialogs, errorDialog } from "@/components/feedback";
import { apiErrorMessage } from "@/api-client";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import { PageTitle } from "@/lib/page-title";
const Dashboard = lazy(() => import("@/pages/dashboard"));
import NotFound from "@/pages/not-found";
const InvoiceFormPage = lazy(() => import("@/pages/invoice-form"));
const InvoiceDetail = lazy(() => import("@/pages/invoice-detail"));
const Invoices = lazy(() => import("./pages/invoices-list"));
const DocumentPrintPage = lazy(() => import("./pages/document-print"));
const TrackingPage = lazy(() => import("./pages/tracking"));
const SettingsPage = lazy(() => import("./pages/settings"));
const PostingsPage = lazy(() => import("./pages/postings"));
const ReportsPage = lazy(() => import("./pages/reports"));
const ApprovalsPage = lazy(() => import("./pages/approvals"));
const ServiceEntriesPage = lazy(() => import("./pages/service-entries"));
const ReconcilePage = lazy(() => import("./pages/reconcile"));
const ProformasList = lazy(() => import("./pages/proformas-list"));
const TrackerPage = lazy(() => import("./pages/tracker"));
const ReceivePaymentPage = lazy(() => import("./pages/receive-payment"));
const PaymentAdvicesPage = lazy(() => import("./pages/payment-advices"));
const PaymentDetailPage = lazy(() => import("./pages/payment-detail"));
const PaymentReportPage = lazy(() => import("./pages/payment-report"));
const UnpaidPage = lazy(() => import("./pages/unpaid"));
const StuckPage = lazy(() => import("./pages/stuck"));
const UserSettingsPage = lazy(() => import("./pages/UserSettings"));
const LocationInvoiceFormPage = lazy(() => import("./pages/location-invoice-form"));
const LocationInvoiceDetail = lazy(() => import("./pages/location-invoice-detail"));
const ReimbursableForm = lazy(() => import("./pages/reim-payments"));
const WccForm = lazy(() => import("./pages/WCCForm"));
const WccList = lazy(() => import("./pages/WccList"));
const WccDetail = lazy(() => import("./pages/WCCDetail"));
const WccEdit = lazy(() => import("./pages/WccEdit"));
const DebitNoteList = lazy(() => import("./pages/debit-notes-list"));
const DebitNoteCreate = lazy(() => import("./pages/debit-notes-create"));
const DebitNoteDetail = lazy(() => import("./pages/debit-notes-detail"));
const DebitNoteEdit = lazy(() => import("./pages/debit-notes-edit"));
import LoginPage from "./pages/login";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "@/components/protected-route";
import { InvoiceWorkspace, MoneyWorkspace, WccWorkspace } from "@/components/money-workspace";

// Data fetching. A page that fails to load explains why in a modal
// (queries can opt out with meta: { silentError: true }).
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err, query) => {
      if (query.meta?.silentError) return;
      const status = (err as { status?: number }).status;
      // 401: the sign-in screen takes over. 403: that part of the page is simply not shown for this role.
      if (status === 401 || status === 403) return;
      errorDialog({ title: "Could not load this", message: apiErrorMessage(err) });
    },
  }),
  defaultOptions: {
    queries: {
      // don't retry what won't change by retrying (sign-in, permission, not found, bad request)
      retry: (count, err) => {
        const status = (err as { status?: number }).status ?? 0;
        return status >= 500 || status === 0 ? count < 2 : false;
      },
    },
  },
});

/** If a screen crashes, show a friendly message instead of a blank page. */
class ScreenErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3">
          <h1 className="text-xl font-semibold">This screen hit a problem</h1>
          <p className="text-muted-foreground">
            Nothing was lost. Reload the page to continue. If it happens again, tell support what you clicked just before.
          </p>
          <button
            className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

// pages that belong together share a workspace (tabs): payments, invoices, WCCs and SEs
const TrackingPageInMoney = () => <InvoiceWorkspace><TrackingPage /></InvoiceWorkspace>;
const PostingsPageInMoney = () => <InvoiceWorkspace><PostingsPage /></InvoiceWorkspace>;
const InvoicesInWorkspace = () => <InvoiceWorkspace><Invoices /></InvoiceWorkspace>;
const ReconcilePageInMoney = () => <WccWorkspace><ReconcilePage /></WccWorkspace>;
const ServiceEntriesInWorkspace = () => <WccWorkspace><ServiceEntriesPage /></WccWorkspace>;
const WccListInWorkspace = () => <WccWorkspace><WccList /></WccWorkspace>;
const UnpaidPageInMoney = () => <MoneyWorkspace><UnpaidPage /></MoneyWorkspace>;
const ReceivePaymentPageInMoney = () => <MoneyWorkspace><ReceivePaymentPage /></MoneyWorkspace>;
const PaymentAdvicesPageInMoney = () => <MoneyWorkspace><PaymentAdvicesPage /></MoneyWorkspace>;
const PaymentDetailPageInMoney = () => <MoneyWorkspace><PaymentDetailPage /></MoneyWorkspace>;
const PaymentReportPageInMoney = () => <MoneyWorkspace><PaymentReportPage /></MoneyWorkspace>;

function PageLoading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Loading page">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
    </div>
  );
}

function Router() {
  return (
    <Suspense fallback={<PageLoading />}>
    <Switch>
      {/* Public — no auth, no Layout */}
      <Route path="/login" component={LoginPage} />

      {/* Print routes don't need the main Layout wrapper, but do need auth */}
      <Route path="/invoices/:id/print">
        <ProtectedRoute>
          <DocumentPrintPage kind="INVOICE" />
        </ProtectedRoute>
      </Route>
      <Route path="/invoices/:id/package">
        <ProtectedRoute>
          <DocumentPrintPage kind="INVOICE" withSupporting />
        </ProtectedRoute>
      </Route>
      <Route path="/location-invoices/:id/print">
        <ProtectedRoute>
          <DocumentPrintPage kind="LOCATION_INVOICE" />
        </ProtectedRoute>
      </Route>
      
      {/* 
        FIX: Add path="/*" (or path="/:path*") so Wouter passes the 
        remaining URL down to the nested Switch.
      */}
      <Route path="/*">
        <ProtectedRoute>
          <Layout>
            <Suspense fallback={<PageLoading />}>
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/dashboard" component={Dashboard} />
              <Route path="/profile" component={UserSettingsPage} />
              <Route path="/invoices/new" component={InvoiceFormPage} />
              <Route path="/reimbursable/new" component={ReimbursableForm} />
              <Route path="/invoices/:id/edit" component={InvoiceFormPage} />
              <Route path="/invoices/:id/copy" component={InvoiceFormPage} />
              <Route path="/invoices/:id" component={InvoiceDetail} />
              <Route path="/invoices" component={InvoicesInWorkspace} />
              <Route path="/location-invoices" component={Invoices} />
              <Route path="/tracking" component={TrackingPageInMoney} />
              <Route path="/postings" component={PostingsPageInMoney} />
              <Route path="/reports" component={ReportsPage} />
              <Route path="/approvals" component={ApprovalsPage} />
              <Route path="/service-entries" component={ServiceEntriesInWorkspace} />
              <Route path="/reconcile" component={ReconcilePageInMoney} />
              <Route path="/proformas" component={ProformasList} />
              <Route path="/tracker" component={TrackerPage} />
              <Route path="/receive-payment" component={ReceivePaymentPageInMoney} />
              <Route path="/payment-advices" component={PaymentAdvicesPageInMoney} />
              <Route path="/payments/report" component={PaymentReportPageInMoney} />
              <Route path="/payments/unpaid" component={UnpaidPageInMoney} />
              <Route path="/stuck" component={StuckPage} />
              <Route path="/payments/:id" component={PaymentDetailPageInMoney} />
              <Route path="/approvals/:id" component={ApprovalsPage} />
              <Route path="/settings" component={SettingsPage} />
              <Route path="/settings/:section" component={SettingsPage} />
              <Route path="/location-invoices/new" component={LocationInvoiceFormPage} />
              <Route path="/location-invoices/:id/edit" component={LocationInvoiceFormPage}/>
              <Route path="/location-invoices/:id" component={LocationInvoiceDetail} />
              <Route path="/debit-notes" component={DebitNoteList} />
              <Route path="/debit-notes/new" component={DebitNoteCreate} />
              <Route path="/debit-notes/:id/edit" component={DebitNoteEdit} />
              <Route path="/debit-notes/:id" component={DebitNoteDetail} />
              <Route path="/wcc" component={WccListInWorkspace} />
              <Route path="/wcc/new" component={WccForm} />
              <Route path="/wcc/:id/edit" component={WccEdit} />
              <Route path="/wcc/:id" component={WccDetail} />
              <Route component={NotFound} />
            </Switch>
            </Suspense>
          </Layout>
        </ProtectedRoute>
      </Route>
    </Switch>
    </Suspense>
  );
}

function App() {
  // Ensure the base URL resolves safely whether in dev or production
  const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider>
            <ScreenErrorBoundary>
              <WouterRouter base={baseUrl}>
                <PageTitle />
                <Router />
              </WouterRouter>
            </ScreenErrorBoundary>
            <Toaster />
            <FeedbackDialogs />
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;