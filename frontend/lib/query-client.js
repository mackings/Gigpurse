import { QueryClient } from "@tanstack/react-query";

export const queryClientInstance = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      // Coming back to the tab (or the app on a phone, where the live
      // connection may have slept) refreshes anything older than staleTime.
      refetchOnWindowFocus: true,
    },
  },
});

// Data the live connection keeps up to date itself, message by message.
// Refetching it wholesale would only repeat what's already there.
const LIVE_KEYS = new Set(["chat-history", "dispute-messages", "notifications", "profile"]);

// Refresh everything on screen right now, and mark the rest out of date so it
// reloads when next opened. React Query only refetches queries a mounted
// component is using, so this is cheap. Used when a notification
// arrives or is clicked: it nearly always means something on the page you're
// looking at (applicants, a gig, a contract, a payment) has changed, and
// clicking a link to the page you're already on doesn't reload it.
export function refreshScreen(queryClient) {
  return queryClient.invalidateQueries({
    predicate: (q) => !LIVE_KEYS.has(q.queryKey[0]),
  });
}
