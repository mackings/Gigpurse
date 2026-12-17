// One contract's page, not the one PayPetal sends people back to.
export function isContractRoute(pathname) {
  return /^\/contracts\/(?!pending(\/|$))[^/]+$/.test(pathname);
}

// Where PayPetal sends people back to after paying.
export function isPaymentReturnRoute(pathname) {
  return /^\/contracts\/pending(\/|$)/.test(pathname);
}

// The job board and a single gig's page. Posting a gig and the old "my jobs"
// link also live under /jobs but aren't part of the board.
export function isJobBoardRoute(pathname) {
  return /^\/jobs(\/(?!(post|mine)$)[^/]+)?$/.test(pathname);
}
