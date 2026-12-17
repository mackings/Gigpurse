import Link from "next/link";
import Image from "next/image";

// `poster` is the redesigned look (the brand manual's deep teal footer). Pages
// that haven't been redesigned yet keep the original.
const POSTER_COLORS =
  "bg-[#104e43] text-white/85 [--foreground:#fff] [--border:rgb(255_255_255/0.2)]";

export default function Footer({ poster = false, white = false }) {
  return (
    <footer className={poster ? `${POSTER_COLORS} [--primary:#fff] ${white ? "" : "dark:[--primary:#ffe5b3]"}` : "bg-muted/40 border-t border-border text-muted-foreground"}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-10">
          <div>
            <div className="flex items-center mb-4">
              {poster ? (
                <Image
                  src="/brand/gigpurse-wordmark-white.webp"
                  alt="GigPurse"
                  width={1825}
                  height={502}
                  unoptimized
                  className="h-9 w-auto"
                />
              ) : (
                <>
                  <Image
                    src="/brand/gigpurse-wordmark-teal.png"
                    alt="GigPurse"
                    width={140}
                    height={40}
                    className="h-7 w-auto dark:hidden"
                  />
                  <Image
                    src="/brand/gigpurse-wordmark-white-on-black.png"
                    alt="GigPurse"
                    width={140}
                    height={40}
                    className="h-7 w-auto hidden dark:block"
                  />
                </>
              )}
            </div>
            <p className="text-sm max-w-xs">Connecting Talent with clients for unforgettable events.</p>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 text-sm">For Clients</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/browse" className="hover:text-primary transition-colors">
                  Browse Talent
                </Link>
              </li>
              <li>
                <Link href="/role-selection" className="hover:text-primary transition-colors">
                  How It Works
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 text-sm">For Talent</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/role-selection" className="hover:text-primary transition-colors">
                  Join as Talent
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 text-sm">Support</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <a href="#" className="hover:text-primary transition-colors">
                  Help Center
                </a>
              </li>
              <li>
                <a href="#" className="hover:text-primary transition-colors">
                  Contact Us
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-border mt-12 pt-8 text-center text-sm">
          <p>© {new Date().getFullYear()} GigPurse. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
