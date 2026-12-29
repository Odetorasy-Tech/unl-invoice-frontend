import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import {
  Loader2,
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { HexField } from "@/components/hex-field";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";

import {
  useLogin,
  useLoginMfa,
  useSetupMfa,
  useEnableMfa,
} from "@/api-client";

type MfaMode = "login" | "setup";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const login = useLogin();
  const loginMfa = useLoginMfa();
  const setupMfa = useSetupMfa();
  const enableMfa = useEnableMfa();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [mfaCode, setMfaCode] = useState("");

  const [challengeToken, setChallengeToken] =
    useState<string | null>(null);

  const [mfaMode, setMfaMode] =
    useState<MfaMode | null>(null);

  const [qrData, setQrData] = useState<{
    secret: string;
    qrCodeDataUrl: string;
  } | null>(null);

  const [backupCodes, setBackupCodes] =
    useState<string[] | null>(null);

  const [copied, setCopied] = useState(false);

  const isPending =
    login.isPending ||
    loginMfa.isPending ||
    setupMfa.isPending ||
    enableMfa.isPending;

  const { user } = useAuth(); // Destructure the user from your auth state

  // Add this effect to catch already logged-in users
  useEffect(() => {
    if (user) {
      setLocation("/");
    }
  }, [user, setLocation]);

  /* ---------------------------------------------------------------------- */
  /*                              PASSWORD LOGIN                            */
  /* ---------------------------------------------------------------------- */

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const result = await login.mutateAsync({
        email,
        password,
      });

      /*
       * MFA is already configured.
       *
       * Do NOT create a session here.
       * The backend has only given us a temporary challenge.
       */
      if (result.status === "mfa_required") {
        setChallengeToken(result.challengeToken);
        setMfaMode("login");
        setMfaCode("");
        return;
      }

      /*
       * MFA has not been configured.
       *
       * Move the user into the MFA setup flow.
       */
      if (result.status === "mfa_setup_required") {
        setChallengeToken(result.challengeToken);
        setMfaMode("setup");
        setMfaCode("");

        /*
         * Immediately request the TOTP secret and QR code.
         */
        const setupResult = await setupMfa.mutateAsync({
          challengeToken: result.challengeToken,
        });

        setQrData({
          secret: setupResult.secret,
          qrCodeDataUrl: setupResult.qrCodeDataUrl,
        });

        return;
      }

      /*
       * This is only possible if the backend says MFA has already been
       * successfully completed.
       */
      setLocation("/dashboard");
    } catch (error: any) {
      toast({
        title: "Login failed",
        description:
          error?.message || "Invalid email or password",
        variant: "destructive",
      });
    }
  };

  /* ---------------------------------------------------------------------- */
  /*                              MFA VERIFY                                */
  /* ---------------------------------------------------------------------- */

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!challengeToken) {
      return;
    }

    if (!mfaCode.trim()) {
      toast({
        title: "Code required",
        description: "Enter the 6-digit verification code.",
        variant: "destructive",
      });
      return;
    }

    try {
      /*
       * FIRST-TIME MFA SETUP
       */
      if (mfaMode === "setup") {
        const result = await enableMfa.mutateAsync({
          challengeToken,
          code: mfaCode.trim(),
        });

        /*
         * MFA is now enabled and the backend has created the real session.
         *
         * Show backup codes before allowing the user to continue.
         */
        setBackupCodes(result.backupCodes);
        setMfaCode("");

        return;
      }

      /*
       * NORMAL MFA LOGIN
       */
      await loginMfa.mutateAsync({
        challengeToken,
        code: mfaCode.trim(),
      });

      setLocation("/");
    } catch (error: any) {
      toast({
        title: "Verification failed",
        description:
          error?.message || "Invalid verification code",
        variant: "destructive",
      });
    }
  };

  /* ---------------------------------------------------------------------- */
  /*                           COPY BACKUP CODES                            */
  /* ---------------------------------------------------------------------- */

  const handleCopyBackupCodes = async () => {
    if (!backupCodes) {
      return;
    }

    try {
      await navigator.clipboard.writeText(
        backupCodes.join("\n"),
      );

      setCopied(true);

      setTimeout(() => {
        setCopied(false);
      }, 2000);

      toast({
        title: "Backup codes copied",
        description:
          "Keep them somewhere safe.",
      });
    } catch {
      toast({
        title: "Could not copy",
        description:
          "Please copy the codes manually.",
        variant: "destructive",
      });
    }
  };

  /* ---------------------------------------------------------------------- */
  /*                              RESET LOGIN                               */
  /* ---------------------------------------------------------------------- */

  const resetLogin = () => {
    setChallengeToken(null);
    setMfaMode(null);
    setMfaCode("");
    setQrData(null);
    setBackupCodes(null);
    setCopied(false);
  };

  /* ---------------------------------------------------------------------- */
  /*                           BACKUP CODE SCREEN                           */
  /* ---------------------------------------------------------------------- */

  if (backupCodes) {
    return (
      <AuthFrame>
        <Card className="w-full max-w-md border-primary">
          <CardHeader className="text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <ShieldAlert className="h-6 w-6 text-primary" />
            </div>

            <CardTitle>
              Save your backup codes
            </CardTitle>

            <CardDescription>
              These codes can be used to access your account
              if you lose access to your authenticator app.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="rounded-lg border bg-muted p-4">
              <div className="grid grid-cols-2 gap-3 text-center font-mono text-sm">
                {backupCodes.map((code, index) => (
                  <div
                    key={`${code}-${index}`}
                    className="rounded bg-background px-2 py-2 tracking-widest"
                  >
                    {code}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
              <strong>Important:</strong> These codes are shown
              only once. If you leave this page without saving
              them, you will not be able to retrieve them again.
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleCopyBackupCodes}
            >
              {copied ? (
                <>
                  <Check className="mr-2 h-4 w-4" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="mr-2 h-4 w-4" />
                  Copy backup codes
                </>
              )}
            </Button>

            <Button
              className="w-full"
              onClick={() => setLocation("/")}
            >
              Continue to Dashboard
            </Button>
          </CardContent>
        </Card>
      </AuthFrame>
    );
  }

  /* ---------------------------------------------------------------------- */
  /*                             MFA SCREEN                                 */
  /* ---------------------------------------------------------------------- */

  if (challengeToken && mfaMode) {
    const isSetup = mfaMode === "setup";

    return (
      <AuthFrame>
        <Card className="w-full max-w-md">
          <CardHeader className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary shadow-sm">
              {isSetup ? (
                <ShieldCheck className="h-6 w-6 text-primary-foreground" />
              ) : (
                <ShieldCheck className="h-6 w-6 text-primary-foreground" />
              )}
            </div>

            <CardTitle className="text-xl">
              {isSetup
                ? "Secure your account"
                : "Two-factor verification"}
            </CardTitle>

            <CardDescription>
              {isSetup
                ? "Set up your authenticator app to continue."
                : "Enter the 6-digit code from your authenticator app."}
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form
              className="space-y-6"
              onSubmit={handleMfaSubmit}
            >
              {/* ---------------------------------------------------------- */}
              {/*                         SETUP                              */}
              {/* ---------------------------------------------------------- */}

              {isSetup && (
                <>
                  {qrData ? (
                    <>
                      <div className="flex flex-col items-center space-y-4">
                        <div className="rounded-xl bg-white p-4 shadow-sm">
                          <img
                            src={qrData.qrCodeDataUrl}
                            alt="Scan this QR code with your authenticator app"
                            className="h-52 w-52"
                          />
                        </div>

                        <div className="w-full space-y-2 text-center">
                          <p className="text-sm font-medium">
                            Scan this QR code
                          </p>

                          <p className="text-xs text-muted-foreground">
                            Use Google Authenticator, Microsoft
                            Authenticator, Authy, or another
                            TOTP-compatible authenticator.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label>
                          Can't scan the QR code?
                        </Label>

                        <div className="rounded-lg bg-muted p-3">
                          <p className="break-all text-center font-mono text-xs">
                            {qrData.secret}
                          </p>
                        </div>

                        <p className="text-xs text-muted-foreground">
                          Enter this secret manually in your
                          authenticator app.
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-center py-8">
                      <Loader2 className="h-6 w-6 animate-spin" />
                    </div>
                  )}
                </>
              )}

              {/* ---------------------------------------------------------- */}
              {/*                         CODE                               */}
              {/* ---------------------------------------------------------- */}

              <div className="space-y-2">
                <Label htmlFor="mfaCode">
                  {isSetup
                    ? "Enter the code from your authenticator"
                    : "Authentication code"}
                </Label>

                <Input
                  id="mfaCode"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) =>
                    setMfaCode(
                      e.target.value.replace(/\D/g, ""),
                    )
                  }
                  autoFocus={!isSetup}
                  autoComplete="one-time-code"
                  placeholder="123456"
                  required
                  className="text-center text-lg tracking-[0.35em]"
                />
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={
                  isPending ||
                  mfaCode.length !== 6 ||
                  (isSetup && !qrData)
                }
              >
                {isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}

                {isSetup
                  ? "Verify & Enable MFA"
                  : "Verify & Sign In"}
              </Button>

              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={isPending}
                onClick={resetLogin}
              >
                Back to login
              </Button>
            </form>
          </CardContent>
        </Card>
      </AuthFrame>
    );
  }

  /* ---------------------------------------------------------------------- */
  /*                             LOGIN SCREEN                               */
  /* ---------------------------------------------------------------------- */

  return (
    <AuthFrame>
      <Card className="w-full max-w-sm">
        <CardHeader className="space-y-3 text-center">
          <img src="/unl-logo.png" alt="Uniterm Nigeria Limited" className="mx-auto h-12 w-auto lg:hidden" />

          <CardTitle className="text-heading font-semibold">
            Sign in to <span className="font-accent text-primary">Uniterm</span>
          </CardTitle>

          <CardDescription>
            Enter your email and password to continue.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form
            className="space-y-4"
            onSubmit={handleLogin}
          >
            <div className="space-y-2">
              <Label htmlFor="email">
                Email
              </Label>

              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) =>
                  setEmail(e.target.value)
                }
                autoFocus
                required
                disabled={isPending}
                placeholder="you@example.com"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">
                Password
              </Label>

              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) =>
                  setPassword(e.target.value)
                }
                required
                disabled={isPending}
              />
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={
                isPending ||
                !email ||
                !password
              }
            >
              {isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}

              Sign in
            </Button>
          </form>
        </CardContent>
      </Card>
    </AuthFrame>
  );
}

/** The frame every sign-in step sits in: brand panel with the hexagon field (wide screens), form on the right. */
function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid-12 min-h-[100dvh] w-full gap-0 bg-background">
      <aside className="relative isolate hidden overflow-hidden border-r border-card-border bg-card lg:col-span-7 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_70%_35%,hsl(var(--brand)/0.2),transparent_65%)]">
          <HexField scale={7} />
        </div>
        <img src="/unl-logo.png" alt="Uniterm Nigeria Limited" className="h-14 w-auto self-start" />
        <div className="stagger max-w-[30rem]">
          <p className="text-display font-semibold">
            Invoices, SAP and payments, <span className="font-accent text-primary">in one place</span>
          </p>
          <p className="mt-4 text-lead text-muted-foreground">
            Raise the invoice, post it, send it and see it paid, with every document attached.
          </p>
        </div>
      </aside>
      <main className="flex items-center justify-center p-4 lg:col-span-5 lg:p-10">
        <div className="stagger flex w-full justify-center">{children}</div>
      </main>
    </div>
  );
}
