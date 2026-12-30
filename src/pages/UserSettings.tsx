import { AppNotificationsCard } from "@/components/app-notifications-card";
import { SessionsCard } from "@/components/sessions-card";
import { assetUrl } from "@/lib/asset-url";
import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  Eye,
  EyeOff,
  FileSignature,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  User,
} from "lucide-react";

import {
  useChangePassword,
  useCurrentUser,
  useRequestProfileImageUpload,
  useRequestSignatureUpload,
  useResetPassword,
  useUpdateProfile,
} from "@/api-client";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

function PasswordInput({
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);

  return (
    <div className="relative">
      <Input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="pr-10"
      />

      <button
        type="button"
        aria-label={show ? "Hide password" : "Show password"}
        onClick={() => setShow((v) => !v)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      >
        {show ? (
          <EyeOff className="h-4 w-4" />
        ) : (
          <Eye className="h-4 w-4" />
        )}
      </button>
    </div>
  );
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function UserSettingsPage() {
  const { toast } = useToast();

  const { data, isLoading } = useCurrentUser();

  const updateProfile = useUpdateProfile();
  const uploadProfileImage = useRequestProfileImageUpload();
  const uploadSignature = useRequestSignatureUpload();

  const changePassword = useChangePassword();
  const resetPassword = useResetPassword();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const signatureInputRef = useRef<HTMLInputElement>(null);

  const user = data?.user ?? null;

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [position, setPosition] = useState("");

  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(
    null,
  );

  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");

  const [mfaCode, setMfaCode] = useState("");

  const [isUploadingSignature, setIsUploadingSignature] = useState(false);

  // --------------------------------------------------------------------------
  // LOAD USER
  // --------------------------------------------------------------------------

  useEffect(() => {
    if (!user) return;

    setFirstName(user.firstName ?? "");
    setLastName(user.lastName ?? "");
    setPosition(user.position ?? "");
    setProfileImageUrl(user.profileImageUrl ?? null);
    setSignatureUrl(user.signature ?? null);
  }, [user]);

  // --------------------------------------------------------------------------
  // SAVE PROFILE
  // --------------------------------------------------------------------------

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!firstName.trim() || !lastName.trim()) {
      toast({
        title: "Name required",
        description:
          "First name and last name are required.",
        variant: "destructive",
      });

      return;
    }

    try {
      await updateProfile.mutateAsync({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        position: position.trim() || null,
        profileImageUrl,
        signature: signatureUrl,
      });

      toast({
        title: "Profile updated",
        description:
          "Your profile information has been saved.",
      });
    } catch (error) {
      toast({
        title: "Could not update profile",
        description: errorMessage(
          error,
          "Please try again.",
        ),
        variant: "destructive",
      });
    }
  };

  // --------------------------------------------------------------------------
  // PROFILE IMAGE
  // --------------------------------------------------------------------------

  const handleProfileImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];

    e.target.value = "";

    if (!file) return;

    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
      ].includes(file.type)
    ) {
      toast({
        title: "Unsupported image",
        description: "Use JPG, PNG or WebP.",
        variant: "destructive",
      });

      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "Image is too large",
        description:
          "Profile images must be 5 MB or smaller.",
        variant: "destructive",
      });

      return;
    }

    try {
      const upload =
        await uploadProfileImage.mutateAsync({
          name: file.name,
          size: file.size,
          contentType: file.type as
            | "image/jpeg"
            | "image/png"
            | "image/webp",
        });

      const result = await fetch(
        upload.uploadURL,
        {
          method: "PUT",
          headers: {
            "Content-Type": file.type,
          },
          body: file,
        },
      );

      if (!result.ok) {
        throw new Error(
          "The image upload failed.",
        );
      }

      await updateProfile.mutateAsync({
  firstName: firstName.trim(),
  lastName: lastName.trim(),
  position: position.trim() || null,
  profileImageUrl: upload.publicUrl,
  signature: signatureUrl,
});

      setProfileImageUrl(upload.publicUrl);

      toast({
        title: "Profile image updated",
        description:
          "Your new profile image is now active.",
      });
    } catch (error) {
      toast({
        title: "Could not upload profile image",
        description: errorMessage(
          error,
          "Please try again.",
        ),
        variant: "destructive",
      });
    }
  };

  // --------------------------------------------------------------------------
  // SIGNATURE
  // --------------------------------------------------------------------------

  const handleSignatureUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];

    e.target.value = "";

    if (!file) return;

    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
      ].includes(file.type)
    ) {
      toast({
        title: "Unsupported signature",
        description:
          "Use JPG, PNG or WebP.",
        variant: "destructive",
      });

      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "Signature is too large",
        description:
          "Signature images must be 5 MB or smaller.",
        variant: "destructive",
      });

      return;
    }

    setIsUploadingSignature(true);

    try {
      // 1. Request signed upload URL
      const upload =
        await uploadSignature.mutateAsync({
          name: file.name,
          size: file.size,
          contentType: file.type as
            | "image/jpeg"
            | "image/png"
            | "image/webp",
        });

      // 2. Upload directly to Supabase
      const result = await fetch(
        upload.uploadURL,
        {
          method: "PUT",
          headers: {
            "Content-Type": file.type,
          },
          body: file,
        },
      );

      if (!result.ok) {
        throw new Error(
          "The signature upload failed.",
        );
      }

      // 3. Save the public URL in the user profile
      await updateProfile.mutateAsync({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        position: position.trim() || null,
        profileImageUrl,
        signature: upload.publicUrl,
      });

      // 4. Immediately update the UI
      setSignatureUrl(upload.publicUrl);

      toast({
        title: "Signature updated",
        description:
          "Your signature has been uploaded successfully.",
      });
    } catch (error) {
      console.error(
        "Signature upload error:",
        error,
      );

      toast({
        title: "Could not upload signature",
        description: errorMessage(
          error,
          "Please try again.",
        ),
        variant: "destructive",
      });
    } finally {
      setIsUploadingSignature(false);
    }
  };

  // --------------------------------------------------------------------------
  // CHANGE PASSWORD
  // --------------------------------------------------------------------------

  const handleChangePassword = async (
    e: React.FormEvent,
  ) => {
    e.preventDefault();

    if (newPassword !== confirmNewPassword) {
      toast({
        title: "Passwords do not match",
        description:
          "New password and confirmation must match.",
        variant: "destructive",
      });

      return;
    }

    try {
      await changePassword.mutateAsync({
        currentPassword,
        newPassword,
      });

      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");

      toast({
        title: "Password changed",
        description:
          "Your password has been updated.",
      });
    } catch (error) {
      toast({
        title: "Could not change password",
        description: errorMessage(
          error,
          "Please check your current password.",
        ),
        variant: "destructive",
      });
    }
  };

  // --------------------------------------------------------------------------
  // RESET PASSWORD
  // --------------------------------------------------------------------------

  const handleResetPassword = async (
    e: React.FormEvent,
  ) => {
    e.preventDefault();

    if (!user?.mfaEnabled) {
      toast({
        title: "MFA required",
        description:
          "Enable MFA before using password reset.",
        variant: "destructive",
      });

      return;
    }

    if (
      resetPasswordValue !==
      resetPasswordConfirm
    ) {
      toast({
        title: "Passwords do not match",
        description:
          "New password and confirmation must match.",
        variant: "destructive",
      });

      return;
    }

    if (!mfaCode.trim()) {
      toast({
        title: "MFA code required",
        description:
          "Enter your authenticator code or backup code.",
        variant: "destructive",
      });

      return;
    }

    try {
      await resetPassword.mutateAsync({
        newPassword: resetPasswordValue,
        mfaCode: mfaCode.trim(),
      });

      setResetPasswordValue("");
      setResetPasswordConfirm("");
      setMfaCode("");

      toast({
        title: "Password reset",
        description:
          "Your password was reset and other active sessions were signed out.",
      });
    } catch (error) {
      toast({
        title: "Password reset failed",
        description: errorMessage(
          error,
          "The MFA code may be invalid.",
        ),
        variant: "destructive",
      });
    }
  };

  // --------------------------------------------------------------------------
  // LOADING / AUTH
  // --------------------------------------------------------------------------

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>Settings</CardTitle>

            <CardDescription>
              You need to be signed in to manage your
              account.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const initials =
    `${firstName[0] ?? ""}${lastName[0] ?? ""}`.toUpperCase();

  // --------------------------------------------------------------------------
  // UI
  // --------------------------------------------------------------------------

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 pb-20 md:p-6">
      <div>
        <h1 className="text-heading font-semibold">
          My profile
        </h1>

        <p className="text-muted-foreground">
          Manage your profile, password and account
          security.
        </p>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* PROFILE */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="h-5 w-5" />
            Profile
          </CardTitle>

          <CardDescription>
            Update your name, profile picture and
            signature.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form
            onSubmit={handleProfileSave}
            className="space-y-6"
          >
            {/* Profile picture */}
            <div className="flex items-center gap-4">
              <div className="relative">
                <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border bg-muted text-2xl font-semibold">
                  {profileImageUrl ? (
                    <img
                      src={profileImageUrl}
                      alt={`${firstName} ${lastName}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    fileInputRef.current?.click()
                  }
                  disabled={
                    uploadProfileImage.isPending ||
                    updateProfile.isPending
                  }
                  className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border bg-background shadow-sm hover:bg-muted disabled:opacity-50"
                  aria-label="Change profile picture"
                >
                  <Camera className="h-4 w-4" />
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleProfileImage}
                />
              </div>

              <div>
                <p className="font-medium">
                  Profile picture
                </p>

                <p className="text-sm text-muted-foreground">
                  JPG, PNG or WebP. Maximum 5 MB.
                </p>
              </div>
            </div>

            {/* Signature */}
            <div className="space-y-3">
              <div>
                <Label>Signature</Label>

                <p className="text-sm text-muted-foreground">
                  Upload your signature for use on
                  invoices and other documents.
                </p>
              </div>

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex h-32 w-full max-w-sm items-center justify-center overflow-hidden rounded-lg border bg-muted/40 p-4">
                  {signatureUrl ? (
                    <img
                      src={assetUrl(signatureUrl)}
                      alt="Your signature"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <FileSignature className="h-8 w-8" />

                      <span className="text-sm">
                        No signature uploaded
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      signatureInputRef.current?.click()
                    }
                    disabled={
                      isUploadingSignature ||
                      updateProfile.isPending
                    }
                  >
                    {isUploadingSignature ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <FileSignature className="mr-2 h-4 w-4" />
                        {signatureUrl
                          ? "Change signature"
                          : "Upload signature"}
                      </>
                    )}
                  </Button>

                  <input
                    ref={signatureInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleSignatureUpload}
                  />

                  <p className="mt-2 text-xs text-muted-foreground">
                    JPG, PNG or WebP. Maximum 5 MB.
                  </p>
                </div>
              </div>
            </div>

            {/* Names */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="firstName">
                  First name
                </Label>

                <Input
                  id="firstName"
                  value={firstName}
                  onChange={(e) =>
                    setFirstName(e.target.value)
                  }
                  autoComplete="given-name"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="lastName">
                  Last name
                </Label>

                <Input
                  id="lastName"
                  value={lastName}
                  onChange={(e) =>
                    setLastName(e.target.value)
                  }
                  autoComplete="family-name"
                />
              </div>
            </div>

            {/* Position */}
            <div className="space-y-2">
              <Label htmlFor="position">
                Position
              </Label>

              <Input
                id="position"
                value={position}
                onChange={(e) =>
                  setPosition(e.target.value)
                }
                placeholder="e.g. Accountant"
                autoComplete="organization-title"
              />

              <p className="text-xs text-muted-foreground">
                Printed under your name on invoices
                and debit notes you prepare.
              </p>
            </div>

            {/* Email */}
            <div className="space-y-2">
              <Label htmlFor="email">
                Email
              </Label>

              <Input
                id="email"
                value={user.email}
                disabled
              />

              <p className="text-xs text-muted-foreground">
                Email address cannot be changed from
                this page.
              </p>
            </div>

            <Button
              type="submit"
              disabled={updateProfile.isPending}
            >
              {updateProfile.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}

              Save profile
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* CHANGE PASSWORD */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5" />
            Change Password
          </CardTitle>

          <CardDescription>
            Use this when you know your current
            password.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form
            onSubmit={handleChangePassword}
            className="max-w-xl space-y-4"
          >
            <div className="space-y-2">
              <Label>Current password</Label>

              <PasswordInput
                value={currentPassword}
                onChange={setCurrentPassword}
                autoComplete="current-password"
              />
            </div>

            <div className="space-y-2">
              <Label>New password</Label>

              <PasswordInput
                value={newPassword}
                onChange={setNewPassword}
                placeholder="At least 8 characters"
                autoComplete="new-password"
              />
            </div>

            <div className="space-y-2">
              <Label>Confirm new password</Label>

              <PasswordInput
                value={confirmNewPassword}
                onChange={setConfirmNewPassword}
                autoComplete="new-password"
              />
            </div>

            <Button
              type="submit"
              disabled={changePassword.isPending}
            >
              {changePassword.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}

              Change password
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* RESET PASSWORD */}
      {/* ------------------------------------------------------------------ */}

      {user.mfaEnabled && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" />
            Forgot your password?
          </CardTitle>

          <CardDescription>
            Set a new one with your authenticator code instead of the current password.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {!user.mfaEnabled ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
              <p className="font-medium">
                MFA is not enabled
              </p>

              <p className="mt-1 text-muted-foreground">
                Enable MFA before using password
                reset.
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleResetPassword}
              className="max-w-xl space-y-4"
            >
              <div className="rounded-lg border bg-muted/40 p-4 text-sm">
                Your authenticator code is verified
                by the server before the password is
                changed. A one-time backup code may
                also be used.
              </div>

              <div className="space-y-2">
                <Label>New password</Label>

                <PasswordInput
                  value={resetPasswordValue}
                  onChange={setResetPasswordValue}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
              </div>

              <div className="space-y-2">
                <Label>
                  Confirm new password
                </Label>

                <PasswordInput
                  value={resetPasswordConfirm}
                  onChange={setResetPasswordConfirm}
                  autoComplete="new-password"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="mfaCode">
                  MFA verification code
                </Label>

                <Input
                  id="mfaCode"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={mfaCode}
                  onChange={(e) =>
                    setMfaCode(e.target.value)
                  }
                  placeholder="6-digit code or backup code"
                  maxLength={32}
                />
              </div>

              <Button
                type="submit"
                disabled={resetPassword.isPending}
              >
                {resetPassword.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}

                Reset password
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      )}

      {/* ------------------------------------------------------------------ */}
      {/* SECURITY */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" />
            Security
          </CardTitle>

          <CardDescription>
            Current account protection status.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <p className="font-medium">
                Two-factor authentication
              </p>

              <p className="text-sm text-muted-foreground">
                {user.mfaEnabled
                  ? "Your account is protected with MFA."
                  : "MFA is not currently enabled."}
              </p>
            </div>

            {user.mfaEnabled ? (
              <div className="flex items-center gap-2 text-sm font-medium">
                <Check className="h-4 w-4" />
                Enabled
              </div>
            ) : (
              <div className="max-w-[16rem] text-right text-sm text-muted-foreground">
                Not on yet. You will be asked to set it up with an authenticator app when you next sign in.
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <AppNotificationsCard />

      <SessionsCard />
    </div>
  );
}
