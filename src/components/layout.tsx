import React, { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Activity,
  Banknote,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Plus,
  ReceiptText,
  Settings,
  Sun,
  User,
  type LucideIcon,
  Landmark,
  TrendingUp,
  Upload,
  ShieldCheck,
  Link2,
  ArrowRightLeft,
  FileQuestion,
  Sheet as SheetIcon,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "./ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { useTheme } from "./theme-provider";
import { useAuth } from "@/hooks/use-auth";
import { useHasRole, useLogout } from "@/api-client";
import { BulkInvoiceDialog } from "./bulk-invoice-dialog";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** extra path prefixes that should also light this item up */
  also?: string[];
}

const MAIN_MENU: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/invoices", label: "Invoices", icon: FileText, also: ["/location-invoices", "/reimbursable"] },
  { href: "/debit-notes", label: "Debit Notes", icon: ReceiptText },
  { href: "/tracking", label: "Tracking", icon: Activity },
  { href: "/postings", label: "Postings & Payments", icon: Landmark },
  { href: "/receive-payment", label: "Receive Payment", icon: Wallet },
  { href: "/payment-advices", label: "Payment Advices", icon: Wallet },
  { href: "/approvals", label: "Approvals", icon: ShieldCheck },
  { href: "/reports", label: "Reports", icon: TrendingUp },
  { href: "/wcc", label: "WCC", icon: ClipboardCheck },
  { href: "/service-entries", label: "Service Entries", icon: Link2 },
  { href: "/reconcile", label: "Reconcile SE & WCC", icon: ArrowRightLeft },
  { href: "/proformas", label: "Pro Formas", icon: FileQuestion },
  { href: "/tracker", label: "Trackers & Reports", icon: SheetIcon },
];

const OTHERS: NavItem[] = [
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/profile", label: "My Profile", icon: User },
];

// The ONLY place new documents are started from (header button on desktop,
// round + button on phones). Lists and detail pages have no create buttons.
const CREATE_ITEMS: { href: string; label: string; description: string; icon: LucideIcon; action?: "bulk" }[] = [
  { href: "/invoices/new", label: "Normal invoice", description: "Standard invoice", icon: FileText },
  { href: "/invoices/new?proforma=1", label: "Pro forma invoice", description: "No bank details; convert later", icon: FileQuestion },
  { href: "#bulk", label: "Bulk invoices", description: "Many invoices from an Excel sheet", icon: Upload, action: "bulk" },
  { href: "/location-invoices/new", label: "Location invoice", description: "Invoice by location", icon: MapPin },
  { href: "/reimbursable/new", label: "Reimbursable", description: "Create a reimbursable", icon: Banknote },
  { href: "/debit-notes/new", label: "Debit note", description: "Create a debit note", icon: ReceiptText },
  { href: "/wcc/new", label: "WCC", description: "Work completion certificate", icon: ClipboardCheck },
];

function CreateItems({ onBulk, padding }: { onBulk: () => void; padding: string }) {
  return (
    <>
      {CREATE_ITEMS.map((item) => {
        const inner = (
          <>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <item.icon className="h-4 w-4 text-primary" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{item.label}</span>
              <span className="text-xs text-muted-foreground">{item.description}</span>
            </span>
          </>
        );
        return item.action === "bulk" ? (
          <DropdownMenuItem key={item.href} className={cn("cursor-pointer gap-3", padding)} onSelect={onBulk}>
            {inner}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem key={item.href} asChild className={cn("cursor-pointer gap-3", padding)}>
            <Link href={item.href}>{inner}</Link>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

function titleFor(location: string): string {
  if (location === "/" || location === "/dashboard") return "Dashboard";
  if (location === "/invoices") return "Invoices";
  if (location === "/invoices/new") return "New invoice";
  if (location.startsWith("/invoices/") && location.endsWith("/edit")) return "Edit invoice";
  if (location.startsWith("/invoices/")) return "Invoice details";
  if (location === "/profile") return "My profile";
  if (location.startsWith("/settings")) return "Settings";
  if (location === "/tracking") return "Tracking";
  if (location === "/postings") return "Postings & Payments";
  if (location === "/reports") return "Reports";
  if (location.startsWith("/approvals")) return "Approvals";
  if (location.startsWith("/service-entries")) return "Service entries";
  if (location.startsWith("/proformas")) return "Pro forma invoices";
  if (location.startsWith("/tracker")) return "Trackers and reports";
  if (location.startsWith("/payment-advices")) return "Payment advices";
  if (location === "/wcc") return "WCC";
  if (location.startsWith("/wcc/")) return "WCC details";
  if (location.startsWith("/location-invoices")) return "Location invoice";
  if (location.startsWith("/reimbursable")) return "Reimbursable";
  if (location === "/debit-notes") return "Debit notes";
  if (location === "/debit-notes/new") return "New debit note";
  if (location.startsWith("/debit-notes/") && location.endsWith("/edit")) return "Edit debit note";
  if (location.startsWith("/debit-notes/")) return "Debit note details";
  return "Uniterm";
}

function useIsActive() {
  const [location] = useLocation();
  return (item: NavItem) => {
    const prefixes = [item.href, ...(item.also ?? [])];
    if (item.href === "/") return location === "/" || location === "/dashboard";
    return prefixes.some((p) => location === p || location.startsWith(p + "/"));
  };
}

function Avatar({ size = "md" }: { size?: "md" | "lg" }) {
  const { user } = useAuth();
  const dim = size === "lg" ? "h-11 w-11 text-base" : "h-9 w-9 text-sm";
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary", dim)}>
      {user?.profileImageUrl ? (
        <img src={user.profileImageUrl} alt="" className="h-full w-full object-cover" />
      ) : user?.firstName ? (
        `${user.firstName[0]}${user.lastName?.[0] || ""}`.toUpperCase()
      ) : (
        <User className="h-4 w-4" />
      )}
    </span>
  );
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-3 overflow-hidden">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <FileText className="h-[18px] w-[18px]" />
      </span>
      {!collapsed && <span className="truncate text-lg font-bold tracking-tight">Uniterm</span>}
    </Link>
  );
}

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const isActive = useIsActive();
  const active = isActive(item);
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        collapsed ? "mx-auto h-10 w-10 justify-center" : "gap-3 px-3 py-2.5",
        active
          ? "bg-primary/10 text-primary"
          : "text-sidebar-foreground hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5",
      )}
    >
      <item.icon className="h-5 w-5 shrink-0" />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const section = (label: string, items: NavItem[]) => (
    <div>
      {collapsed ? (
        <div className="mx-auto mb-2 mt-5 h-px w-6 bg-border" aria-hidden />
      ) : (
        <p className="mb-2 mt-6 px-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      )}
      <div className="space-y-1">
        {items.map((it) => (
          <NavLink key={it.href} item={it} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </div>
    </div>
  );
  return (
    <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
      {section("Main menu", MAIN_MENU)}
      {section("Others", OTHERS)}
    </nav>
  );
}

function CreateMenu({ compact, onBulk }: { compact?: boolean; onBulk: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="gap-2 rounded-lg" aria-label="Create">
          <Plus className="h-4 w-4" />
          {!compact && <span>Create</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Create new</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <CreateItems onBulk={onBulk} padding="py-2.5" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const canCreate = useHasRole("PREPARER");
  const [bulkOpen, setBulkOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { user } = useAuth();
  const logout = useLogout();
  const isActive = useIsActive();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("unl-sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("unl-sidebar", collapsed ? "collapsed" : "open");
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  // close the drawer whenever the route changes
  useEffect(() => setDrawerOpen(false), [location]);

  const handleLogout = async () => {
    await logout.mutateAsync();
    setLocation("/login");
  };

  const fullName = user?.firstName ? `${user.firstName} ${user.lastName || ""}`.trim() : "My account";

  const ThemeToggle = (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      className="rounded-full"
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
    >
      {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </Button>
  );

  const bottomItems = [MAIN_MENU[0], MAIN_MENU[1]];
  const bottomItemsRight = [MAIN_MENU[2]];

  const bottomLink = (item: NavItem) => {
    const active = isActive(item);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors",
          active ? "text-primary" : "text-muted-foreground",
        )}
      >
        <item.icon className="h-5 w-5" />
        <span className="truncate">{item.label}</span>
      </Link>
    );
  };

  return (
    <div className="flex h-[100dvh] w-full bg-shell text-foreground">
      <BulkInvoiceDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      {/* Desktop sidebar (xl and up) */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col bg-sidebar transition-[width] duration-300 ease-out xl:flex",
          collapsed ? "w-[72px]" : "w-[270px]",
        )}
      >
        <div className={cn("flex h-16 items-center px-4", collapsed ? "justify-center" : "justify-between")}>
          <Brand collapsed={collapsed} />
        </div>
        <SidebarNav collapsed={collapsed} />
        <div className="p-3">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5",
              collapsed ? "mx-auto w-10 justify-center px-0" : "w-full",
            )}
          >
            {collapsed ? <ChevronsRight className="h-5 w-5" /> : <ChevronsLeft className="h-5 w-5" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>

      {/* Drawer (below xl) */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" className="flex w-[290px] max-w-[85vw] flex-col gap-0 border-r bg-sidebar p-0 [&>button]:right-3 [&>button]:top-4">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation menu</SheetDescription>
          <div className="flex h-16 items-center px-4">
            <Brand />
          </div>
          <SidebarNav onNavigate={() => setDrawerOpen(false)} />
          <div className="border-t p-3">
            <div className="flex items-center gap-3 px-2 py-2">
              <Avatar />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{fullName}</p>
                <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                handleLogout();
              }}
              className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
            >
              <LogOut className="h-5 w-5" />
              Log out
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Main column: inset rounded panel on lg+, edge to edge below */}
      <div className="flex min-w-0 flex-1 flex-col lg:p-3 xl:p-4 xl:pl-0">
        <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background lg:rounded-2xl lg:border lg:shadow-sm">
          <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b bg-background/80 px-4 backdrop-blur md:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2 xl:hidden"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </Button>
              <h1 className="truncate text-lg font-semibold tracking-tight md:text-xl">{titleFor(location)}</h1>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              {canCreate && (
                <div className="hidden md:block">
                  <CreateMenu onBulk={() => setBulkOpen(true)} />
                </div>
              )}
              {ThemeToggle}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Account menu"
                    className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Avatar />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex items-center gap-3">
                      <Avatar />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                      </div>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setLocation("/profile")} className="cursor-pointer gap-2">
                    <User className="h-4 w-4" /> My profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setLocation("/settings")} className="cursor-pointer gap-2">
                    <Settings className="h-4 w-4" /> Settings
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={handleLogout}
                    className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                  >
                    <LogOut className="h-4 w-4" /> Log out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* relative: absolutely positioned descendants (Radix hidden selects, sr-only) must be clipped by this scroller, not spill into the window scroll */}
          <main className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            <div className="mx-auto w-full max-w-[1440px] p-4 pb-28 md:p-6 md:pb-8 2xl:p-8">{children}</div>
          </main>
        </div>

        {/* Phone bottom bar */}
        <nav
          aria-label="Quick navigation"
          className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur md:hidden"
        >
          {bottomItems.map(bottomLink)}
          {canCreate && <div className="flex flex-1 items-center justify-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Create"
                  className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-card transition-transform active:scale-95"
                >
                  <Plus className="h-7 w-7" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" sideOffset={12} className="w-64">
                <DropdownMenuLabel>Create new</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <CreateItems onBulk={() => setBulkOpen(true)} padding="py-3" />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>}
          {bottomItemsRight.map(bottomLink)}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium text-muted-foreground"
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}