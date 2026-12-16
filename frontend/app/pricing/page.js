import Link from "next/link";
import { backendFetch } from "@/lib/backend";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { posterFont } from "@/lib/poster-font";
import { formatMoney } from "@/lib/utils";
import { Check, CheckCircle2, HandCoins, Minus, Wallet } from "lucide-react";
import styles from "./pricing.module.css";

export const metadata = {
  title: "Pricing — GigPurse",
  description: "GigPurse's fee structure for clients and talent.",
};

// Server-rendered, straight from the backend's own rates (see
// usecase/pricing.go) rather than a hardcoded copy that could drift —
// backendFetch talks to the Go API directly, no auth needed for this route.
async function getPricing() {
  const fallback = { talent_commission_rate: 0.1, client_service_fee_rate: 0.05 };
  try {
    const { envelope } = await backendFetch("/pricing");
    return envelope?.success ? envelope.data : fallback;
  } catch {
    return fallback;
  }
}

// Grouped like Upwork's "Key Features" table, but for GigPurse's real,
// single-rate, two-sided structure — a feature applies to whichever side
// (or both) actually gets it, not "Basic vs Plus" tiers that don't exist.
const FEATURE_GROUPS = [
  {
    title: "Find the right match",
    rows: [
      {
        name: "Marketplace access",
        detail: "Browse every verified talent profile or open gig on the platform, no cost to look around.",
        client: true,
        talent: true,
      },
      {
        name: "Ratings & reviews after every contract",
        detail: "Both sides leave a review once a contract completes, building a track record either can point to.",
        client: true,
        talent: true,
      },
      {
        name: "Post a gig or apply directly",
        detail: "Clients post as many gigs as they like; talent applies with a proposal and price bid — neither costs anything.",
        client: true,
        talent: true,
      },
      {
        name: "Direct booking requests",
        detail: "Skip the job post entirely and book someone you already know the fit for.",
        client: true,
        talent: true,
      },
    ],
  },
  {
    title: "Get paid, safely",
    rows: [
      {
        name: "Secure escrow on every milestone",
        detail: "Funds sit with our payment partner, PayPetal, the moment a milestone is funded — never released without the client's go-ahead.",
        client: true,
        talent: true,
      },
      {
        name: "Milestone-based payments",
        detail: "Break a contract into milestones and pay only for approved work, not the whole budget upfront.",
        client: true,
        talent: true,
      },
      {
        name: "Bank payouts",
        detail: "Once a milestone is released, PayPetal sends your share straight to your linked bank account.",
        client: false,
        talent: true,
      },
      {
        name: "Release reminders",
        detail: "Request release on a funded milestone and we keep reminding the client. If they don't respond, open a dispute and a moderator steps in.",
        client: false,
        talent: true,
      },
      {
        name: "Moderator-reviewed dispute resolution",
        detail: "If something goes wrong, a moderator reviews the case and decides how funds are settled — not either party alone.",
        client: true,
        talent: true,
      },
    ],
  },
  {
    title: "Stay in sync",
    rows: [
      {
        name: "Real-time in-app messaging",
        detail: "Message your client or talent directly, with milestone cards you can act on right inside the chat.",
        client: true,
        talent: true,
      },
      {
        name: "Contract workspace",
        detail: "Every milestone, payment, and status update for a contract lives in one place.",
        client: true,
        talent: true,
      },
      {
        name: "Notifications for every update",
        detail: "In-app and email alerts the moment a booking, milestone, or message needs your attention.",
        client: true,
        talent: true,
      },
    ],
  },
];

const CLIENT_POINTS = [
  "Post unlimited gigs, free",
  "Pay only for approved work",
  "Escrow protection on every milestone",
  "Moderator support if a dispute comes up",
];

const TALENT_POINTS = [
  "Free profile, portfolio, and applications",
  "No fee unless you actually get paid",
  "Bank payouts on release",
  "Moderator support if a client goes quiet",
];

const ESCROW_STEPS = [
  {
    icon: Wallet,
    title: "Client funds a milestone",
    body: "Money moves into secure escrow, held by our payment partner PayPetal — not released to talent yet.",
  },
  {
    icon: CheckCircle2,
    title: "Talent delivers the work",
    body: "Both sides communicate and track progress right inside the contract.",
  },
  {
    icon: HandCoins,
    title: "Client releases payment",
    body: "Once the client confirms with a code GigPurse emails them, PayPetal sends the talent's share straight to their bank account.",
  },
];

function FeatureCell({ side, included }) {
  const Icon = included ? Check : Minus;
  return (
    <span className={included ? styles.yes : styles.no}>
      <Icon aria-hidden="true" />
      <span className="sr-only">{`${side}: ${included ? "yes" : "no"}`}</span>
    </span>
  );
}

function Points({ items }) {
  return (
    <ul className={styles.points}>
      {items.map((item) => (
        <li key={item}>
          <Check aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  );
}

export default async function PricingPage() {
  const { talent_commission_rate: talentRate, client_service_fee_rate: clientRate } = await getPricing();

  const exampleAgreedPrice = 100000;
  const talentTakeHome = exampleAgreedPrice * (1 - talentRate);
  const platformFee = exampleAgreedPrice * (talentRate + clientRate);
  const clientTotal = exampleAgreedPrice + exampleAgreedPrice * clientRate;

  return (
    <div className={`${styles.page} ${posterFont.className}`}>
      <section className={styles.hero}>
        <h1>Simple, transparent pricing</h1>
        <p>
          One flat rate for everyone. No subscriptions, no listing fees, nothing charged until money actually
          moves — and every payment sits in secure escrow until the client releases it.
        </p>
      </section>

      {/* The two sides of the marketplace, not competing tiers. */}
      <section className={styles.sides} aria-label="Rates">
        <div className={styles.client}>
          <h2>For clients</h2>
          <p>Hire talent for any gig, big or small</p>
          <p className={styles.rate}>+{Math.round(clientRate * 100)}%</p>
          <p className={styles.fee}>service fee, added on top of what you agree with talent</p>
          <p>
            For example, a {formatMoney(exampleAgreedPrice)} milestone costs {formatMoney(clientTotal)}, plus PayPetal&apos;s
            processing fee, which is shown at checkout before you pay.
          </p>
          <Points items={CLIENT_POINTS} />
          <Link href="/role-selection" className={styles.button}>
            Get started for free
          </Link>
        </div>

        <div className={styles.talent}>
          <h2>
            For talent <span className={styles.tag}>Most common</span>
          </h2>
          <p>Get booked and paid for your work</p>
          <p className={styles.rate}>Keep {Math.round((1 - talentRate) * 100)}%</p>
          <p className={styles.fee}>{Math.round(talentRate * 100)}% commission, only charged when you&apos;re paid</p>
          <p>
            A {formatMoney(exampleAgreedPrice)} milestone pays out {formatMoney(talentTakeHome)} to your bank account.
          </p>
          <Points items={TALENT_POINTS} />
          <Link href="/role-selection" className={styles.button}>
            Get started for free
          </Link>
        </div>
      </section>

      <section className={`${styles.band} ${styles.features}`}>
        <h2>Key features</h2>
        <div>
          <div className={styles.columns} aria-hidden="true">
            <span />
            <span>Client</span>
            <span>Talent</span>
          </div>
          {FEATURE_GROUPS.map((group) => (
            <div key={group.title} className={styles.group}>
              <h3>{group.title}</h3>
              <Accordion type="multiple">
                {group.rows.map((row) => (
                  <AccordionItem key={row.name} value={row.name} className={styles.row}>
                    <AccordionTrigger className={styles.trigger}>
                      <span className={styles.cells}>
                        <span>{row.name}</span>
                        <FeatureCell side="Client" included={row.client} />
                        <FeatureCell side="Talent" included={row.talent} />
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className={styles.detail}>{row.detail}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          ))}
        </div>
      </section>

      <section className={`${styles.band} ${styles.paper}`}>
        <h2>A worked example</h2>
        <p className={styles.intro}>Say a client and talent agree on a {formatMoney(exampleAgreedPrice)} milestone:</p>
        {/* Both rows are the same money, so the second is cut in proportion. */}
        <div className={styles.money} style={{ "--talent": `${talentTakeHome}fr`, "--platform": `${platformFee}fr` }}>
          <div className={styles.pays}>
            <p>Client pays</p>
            <p className={styles.figure}>{formatMoney(clientTotal)}</p>
            <p>agreed price + {Math.round(clientRate * 100)}% fee, plus PayPetal&apos;s processing fee at checkout</p>
          </div>
          <div className={styles.receives}>
            <p>Talent receives</p>
            <p className={styles.figure}>{formatMoney(talentTakeHome)}</p>
            <p>agreed price − {Math.round(talentRate * 100)}% commission</p>
          </div>
          <div className={styles.earns}>
            <p>GigPurse earns</p>
            <p className={styles.figure}>{formatMoney(platformFee)}</p>
            <p>combined commission + fee</p>
          </div>
        </div>

        <h2>How escrow works</h2>
        <ol className={styles.steps}>
          {ESCROW_STEPS.map(({ icon: Icon, title, body }) => (
            <li key={title}>
              <span className={styles.chip}>
                <Icon aria-hidden="true" />
              </span>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={`${styles.band} ${styles.closing}`}>
        <h2>No hidden fees</h2>
        <div>
          <ul className={styles.noFees}>
            <li>No subscription or monthly fee for either side</li>
            <li>No fee to post a job or apply to one</li>
            <li>No fee to build or browse a portfolio</li>
            <li>Nothing charged until a milestone is actually funded</li>
            <li>PayPetal&apos;s processing fee is shown at checkout, before the client pays</li>
          </ul>
          <div className={styles.actions}>
            <Link href="/role-selection" className={styles.button}>
              Get started
            </Link>
            <Link href="/browse" className={styles.button}>
              Browse talent
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
