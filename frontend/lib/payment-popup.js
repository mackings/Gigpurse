const POPUP_FEATURES = "width=480,height=760,menubar=no,toolbar=no,location=yes,status=no";

// PayPetal has no embeddable checkout (their payment page sends
// X-Frame-Options: DENY, and there's no JS SDK) — a popup is the closest
// thing to "stay on the site" that's actually achievable: the main
// GigPurse tab never navigates away, only a separate window does.
//
// `/contracts/pending` (where PayPetal redirects back to) detects it's
// running inside this popup and posts a message + closes itself once the
// payment is confirmed — this is what fires `onClose`. If the user closes
// the popup manually instead, the fallback poll on `popup.closed` catches
// that too, so `onClose` always eventually fires either way.
export function openPaymentPopup(url, { onClose, popup: opened } = {}) {
  let popup = opened;
  if (popup && !popup.closed) {
    popup.location.href = url;
  } else {
    popup = window.open(url, "paypetal-checkout", POPUP_FEATURES);
  }
  if (!popup) {
    // Blocked by a popup blocker (some browsers are strict about `window.open`
    // calls that happen after an awaited API response, not a direct click) —
    // fall back to the old same-tab redirect rather than leaving the user stuck.
    window.location.href = url;
    return;
  }
  popup.focus();

  let done = false;
  function finish() {
    if (done) return;
    done = true;
    clearInterval(poll);
    window.removeEventListener("message", handleMessage);
    onClose?.();
  }

  function handleMessage(event) {
    if (event.origin !== window.location.origin) return;
    if (event.data?.source !== "gigpurse-payment") return;
    finish();
  }
  window.addEventListener("message", handleMessage);

  const poll = setInterval(() => {
    if (popup.closed) finish();
  }, 700);
}

// payWithPopup opens the checkout window straight away, on the click itself,
// so browsers allow it even though the payment link only arrives after one
// or more API calls (hiring someone, then starting their payment). getUrl
// returns the checkout link; if it fails, the blank window is closed and the
// error is passed on.
export async function payWithPopup(getUrl, { onClose } = {}) {
  const popup = window.open("", "paypetal-checkout", POPUP_FEATURES);
  if (popup) {
    try {
      popup.document.title = "Opening secure checkout…";
      popup.document.body.style.cssText = "font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;color:#555";
      popup.document.body.textContent = "Opening PayPetal's secure checkout…";
    } catch {
      // Not ours to write to; it'll be pointed at the checkout below anyway.
    }
  }
  let url;
  try {
    url = await getUrl();
  } catch (err) {
    popup?.close();
    throw err;
  }
  if (!url) {
    popup?.close();
    return;
  }
  openPaymentPopup(url, { onClose, popup });
}
