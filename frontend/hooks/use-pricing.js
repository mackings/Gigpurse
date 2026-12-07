"use client";

import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

// GigPurse's fees: the client pays the agreed price plus clientRate, and the
// talent receives it less talentRate.
export function usePricing() {
  const { data } = useQuery({ queryKey: ["pricing"], queryFn: () => apiGet("/pricing"), staleTime: Infinity });
  return {
    talentRate: data?.talent_commission_rate ?? 0.1,
    clientRate: data?.client_service_fee_rate ?? 0.05,
  };
}
