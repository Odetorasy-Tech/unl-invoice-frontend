import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, type ReactNode } from "react";
import { FeedbackDialogs, errorDialog } from "@/components/feedback";
import { apiErrorMessage } from "@/api-client";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import Dashboard from "@/pages/dashboard";
import NotFound from "@/pages/not-found";
import InvoiceCreatePage from "@/pages/invoice-create";
import InvoiceEditPage from "@/pages/invoice-edit";
import InvoiceDetail from "@/pages/invoice-detail";
import InvoicePrint from "@/pages/invoice-print";
import InvoicePackagePrint from "@/pages/invoice-package-print";
import Invoices from "./pages/invoices-list";
import TrackingPage from "./pages/tracking";
import SettingsPage from "./pages/settings";
import PostingsPage from "./pages/postings";
import ReportsPage from "./pages/reports";
import ApprovalsPage from "./pages/approvals";
import ServiceEntriesPage from "./pages/service-entries";
import ReconcilePage from "./pages/reconcile";
import ProformasList from "./pages/proformas-list";
import TrackerPage from "./pages/tracker";
import ReceivePaymentPage from "./pages/receive-payment";
import PaymentAdvicesPage from "./pages/payment-advices";
import UserSettingsPage from "./pages/UserSettings";
import LocationInvoiceCreatePage from "./pages/location-invoices-create";
import LocationInvoiceEditPage from "./pages/location-invoices-edit";
import LocationInvoiceDetail from "./pages/location-invoice-detail";
import LocationInvoicePrint from "./pages/location-invoice-print";
import ReimbursableForm from "./pages/reim-payments";
import WccForm from "./pages/WCCForm";
import WccList from "./pages/WccList";
import WccDetail from "./pages/WCCDetail";
import WccEdit from "./pages/WccEdit";
import DebitNoteList from "./pages/debit-notes-list";
import DebitNoteCreate from "./pages/debit-notes-create";
import DebitNoteDetail from "./pages/debit-notes-detail";
import DebitNoteEdit from "./pages/debit-notes-edit";
import LoginPage from "./pages/login";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "@/components/protected-route";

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

function Router() {
  return (
    <Switch>
      {/* Public — no auth, no Layout */}
      <Route path="/login" component={LoginPage} />

      {/* Print routes don't need the main Layout wrapper, but do need auth */}
      <Route path="/invoices/:id/print">
        <ProtectedRoute>
          <InvoicePrint />
        </ProtectedRoute>
      </Route>
      <Route path="/invoices/:id/package">
        <ProtectedRoute>
          <InvoicePackagePrint />
        </ProtectedRoute>
      </Route>
      <Route path="/location-invoices/:id/print">
        <ProtectedRoute>
          <LocationInvoicePrint />
        </ProtectedRoute>
      </Route>
      
      {/* 
        FIX: Add path="/*" (or path="/:path*") so Wouter passes the 
        remaining URL down to the nested Switch.
      */}
      <Route path="/*">
        <ProtectedRoute>
          <Layout>
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/dashboard" component={Dashboard} />
              <Route path="/profile" component={UserSettingsPage} />
              <Route path="/invoices/new" component={InvoiceCreatePage} />
              <Route path="/reimbursable/new" component={ReimbursableForm} />
              <Route path="/invoices/:id/edit" component={InvoiceEditPage} />
              <Route path="/invoices/:id/copy" component={InvoiceEditPage} />
              <Route path="/invoices/:id" component={InvoiceDetail} />
              <Route path="/invoices" component={Invoices} />
              <Route path="/tracking" component={TrackingPage} />
              <Route path="/postings" component={PostingsPage} />
              <Route path="/reports" component={ReportsPage} />
              <Route path="/approvals" component={ApprovalsPage} />
              <Route path="/service-entries" component={ServiceEntriesPage} />
              <Route path="/reconcile" component={ReconcilePage} />
              <Route path="/proformas" component={ProformasList} />
              <Route path="/tracker" component={TrackerPage} />
              <Route path="/receive-payment" component={ReceivePaymentPage} />
              <Route path="/payment-advices" component={PaymentAdvicesPage} />
              <Route path="/approvals/:id" component={ApprovalsPage} />
              <Route path="/settings" component={SettingsPage} />
              <Route path="/settings/:section" component={SettingsPage} />
              <Route path="/location-invoices/new" component={LocationInvoiceCreatePage} />
              <Route path="/location-invoices/:id/edit" component={LocationInvoiceEditPage}/>
              <Route path="/location-invoices/:id" component={LocationInvoiceDetail} />
              <Route path="/debit-notes" component={DebitNoteList} />
              <Route path="/debit-notes/new" component={DebitNoteCreate} />
              <Route path="/debit-notes/:id/edit" component={DebitNoteEdit} />
              <Route path="/debit-notes/:id" component={DebitNoteDetail} />
              <Route path="/wcc" component={WccList} />
              <Route path="/wcc/new" component={WccForm} />
              <Route path="/wcc/:id/edit" component={WccEdit} />
              <Route path="/wcc/:id" component={WccDetail} />
              <Route component={NotFound} />
            </Switch>
          </Layout>
        </ProtectedRoute>
      </Route>
    </Switch>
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