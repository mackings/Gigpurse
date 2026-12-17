"use client";

import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

export function useCurrentUser() {
  const query = useQuery({
    queryKey: ["profile", "me"],
    queryFn: () => apiGet("/users/profile"),
    retry: false,
  });

  return {
    user: query.data ?? null,
    isLoading: query.isLoading,
    // 401: the session was refused (expired, or from another server).
    signedOut: query.error?.status === 401,
    isAuthenticated: !!query.data && !query.isError,
    refetch: query.refetch,
  };
}
