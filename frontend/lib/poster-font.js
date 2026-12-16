import localFont from "next/font/local";

// The app-wide Bricolage import only carries the weight axis. The redesigned
// pages' poster type also needs the width axis (font-stretch), so they load
// the fuller file of the same brand typeface.
export const posterFont = localFont({
  src: "../node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2",
  weight: "200 800",
  declarations: [{ prop: "font-stretch", value: "75% 100%" }],
  display: "swap",
});
