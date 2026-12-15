import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "./custom-fetch";

// Mirrors backend SafeUser (src/db/schema/auth.ts) — never includes
// passwordHash, mfaSecret, or mfaBackupCodes.
export type SafeUser = {
  id: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  profileImageUrl?: string | null;
  signature?: string | null;
  mfaEnabled: boolean;
  createdAt: string;
  updatedAt: string;
  position:string;
  role?: "VIEWER" | "PREPARER" | "APPROVER" | "ADMIN";
};

export type LoginResult =
  | {
      status: "ok";
      user: SafeUser;
      token: string;
    }
  | {
      status: "mfa_required";
      challengeToken: string;
    }
  | {
      status: "mfa_setup_required";
      challengeToken: string;
    };

export const AUTH_ME_QUERY_KEY = ["auth", "me"] as const;

// GET /auth/me
export function useCurrentUser() {
  return useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: () =>
      customFetch<{ user: SafeUser | null }>("/api/auth/me"),
    staleTime: 60_000,
    retry: false,
  });
}

// Minimal user shape for pickers (e.g. Prepared By). Mirrors GET /auth/users.
export type UserListItem = {
  id: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  position?: string | null;
  role?: "VIEWER" | "PREPARER" | "APPROVER" | "ADMIN";
};

// GET /auth/users
export function useListUsers() {
  return useQuery({
    queryKey: ["auth", "users"],
    queryFn: () => customFetch<UserListItem[]>("/api/auth/users"),
    staleTime: 5 * 60_000,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      customFetch<LoginResult>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(body),
      }),

    onSuccess: (result) => {
      // Only update the authenticated user when MFA has been completed.
      if (result.status === "ok") {
        queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
          user: result.user,
        });
      }
    },
  });
}

export function useLoginMfa() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: {
      challengeToken: string;
      code: string;
    }) =>
      customFetch<LoginResult>("/api/auth/login/mfa", {
        method: "POST",
        body: JSON.stringify(body),
      }),

    onSuccess: (result) => {
      if (result.status === "ok") {
        localStorage.setItem("auth_token", result.token);
        queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
          user: result.user,
        });
      }
    },
  });
}

export function useSetupMfa() {
  return useMutation({
    mutationFn: async (data: { challengeToken: string }) => {
      // customFetch automatically parses JSON and throws ApiError if !res.ok
      return await customFetch<{
        secret: string;
        otpauthUri: string;
        qrCodeDataUrl: string;
      }>("/api/auth/mfa/setup", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
  });
}

export function useEnableMfa() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { challengeToken: string; code: string }) => {
      return await customFetch<{
        status: "ok";
        user: SafeUser; // Make sure SafeUser is imported
        backupCodes: string[];
        token: string;
      }>("/api/auth/mfa/enable", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    onSuccess: (result) => {
      // Make sure AUTH_ME_QUERY_KEY is imported
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
        user: result.user,
      });
    },
  });
}

// --------------------------------------------------------------------------
// USER SETTINGS & PROFILE HOOKS
// --------------------------------------------------------------------------

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: {
      firstName: string;
      lastName: string;
      profileImageUrl?: string | null;
      signature: string | null;
      position: string | null;
    }) =>
      customFetch<{ success: boolean; user: SafeUser }>(
        "/api/auth/profile",
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      ),

    onSuccess: (result) => {
      // Instantly update the UI (sidebar avatar, name, signature, etc.)
      // without reloading.
      if (result.success && result.user) {
        queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
          user: result.user,
        });
      }
    },
  });
}

export function useRequestProfileImageUpload() {
  return useMutation({
    mutationFn: (body: {
      name: string;
      size: number;
      contentType: "image/jpeg" | "image/png" | "image/webp";
    }) =>
      customFetch<{
        uploadURL: string;
        objectPath: string;
        publicUrl: string;
      }>("/api/auth/profile-image/request-url", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  });
}

// --------------------------------------------------------------------------
// SIGNATURE UPLOAD
// --------------------------------------------------------------------------

export function useRequestSignatureUpload() {
  return useMutation({
    mutationFn: (body: {
      name: string;
      size: number;
      contentType: "image/jpeg" | "image/png" | "image/webp";
    }) =>
      customFetch<{
        uploadURL: string;
        objectPath: string;
        publicUrl: string;
      }>("/api/auth/signature/request-url", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: {
      currentPassword: string;
      newPassword: string;
    }) =>
      customFetch<{ success: boolean }>(
        "/api/auth/settings/change-password",
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      ),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (body: {
      newPassword: string;
      mfaCode: string;
    }) =>
      customFetch<{ success: boolean }>(
        "/api/auth/settings/reset-password",
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      ),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      customFetch<{ success: boolean }>("/api/auth/logout", {
        method: "POST",
      }),

    onSuccess: () => {
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
        user: null,
      });

      queryClient.clear();
    },
  });
}