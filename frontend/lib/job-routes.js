// One contract's page, not the one PayPetal sends people back to.
export function isContractRoute(pathname) {
  return /^\/contracts\/(?!pending(\/|$))[^/]+$/.test(pathname);
}

// The job board and a single gig's page. Posting a gig and the old "my jobs"
// link also live under /jobs but still have the regular look.
export function isJobBoardRoute(pathname) {
  return /^\/jobs(\/(?!(post|mine)$)[^/]+)?$/.test(pathname);
}
