import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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

// Initialize the data fetching client
const queryClient = new QueryClient();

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
              <Route path="/invoices/:id" component={InvoiceDetail} />
              <Route path="/invoices" component={Invoices} />
              <Route path="/tracking" component={TrackingPage} />
              <Route path="/postings" component={PostingsPage} />
              <Route path="/reports" component={ReportsPage} />
              <Route path="/approvals" component={ApprovalsPage} />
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
            <WouterRouter base={baseUrl}>
              <Router />
            </WouterRouter>
            <Toaster />
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;