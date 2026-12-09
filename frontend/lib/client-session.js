import { apiPost, logout } from "@/lib/api";

const ME = ["profile", "me"];

// Switch the app to a different signed-in account (or to nobody): drop
// everything cached for the previous one, then set who's signed in. The
// profile entry is set rather than removed, so every screen watching it
// (including the live connection in RealtimeProvider, which reconnects as the
// new account) hears about the change straight away.
export function resetSession(queryClient, user) {
  queryClient.cancelQueries();
  queryClient.removeQueries({ predicate: (q) => !(q.queryKey[0] === ME[0] && q.queryKey[1] === ME[1]) });
  queryClient.setQueryData(ME, user ?? null);
}

// Stop this device getting push alerts for the account that's signing out.
// Best effort, and capped at a few seconds so signing out never hangs on it.
async function forgetPushOnThisDevice() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const work = (async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await apiPost("/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  })();
  await Promise.race([work.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
}

export async function signOut(queryClient) {
  await forgetPushOnThisDevice();
  try {
    await logout();
  } finally {
    resetSession(queryClient, null);
  }
}
