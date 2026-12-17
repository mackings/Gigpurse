// The job board and a single gig's page. Posting a gig and the old "my jobs"
// link also live under /jobs but still have the regular look.
export function isJobBoardRoute(pathname) {
  return /^\/jobs(\/(?!(post|mine)$)[^/]+)?$/.test(pathname);
}
