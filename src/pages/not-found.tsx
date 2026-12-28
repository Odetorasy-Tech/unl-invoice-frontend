import { Link } from "wouter";

// shown for an address the app does not know
export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-[1.25rem] border border-card-border bg-card p-8 text-center">
        <div className="hexagon mx-auto mb-5 flex h-14 w-14 items-center justify-center bg-brand font-semibold text-brand-foreground">404</div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Page <span className="font-accent text-primary">not found</span>
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">This address does not match any page. It may have moved, or the link is wrong.</p>
        <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-full bg-brand px-5 text-sm font-semibold text-brand-foreground hover:opacity-90">
          Go to the dashboard
        </Link>
      </div>
    </div>
  );
}
