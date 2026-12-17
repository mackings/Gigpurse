"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import CurrencyInput from "@/components/ui/currency-input";
import AddPayoutAccountModal from "@/components/wallet/AddPayoutAccountModal";
import StepTrack from "@/components/payments/StepTrack";
import { useCurrentUser } from "@/hooks/use-current-user";
import { usePressLock } from "@/hooks/use-press-lock";
import { formatMoney, JOB_DURATION_LABELS, JOB_EXPERIENCE_LABELS, JOB_PROJECT_TYPE_LABELS } from "@/lib/utils";
import { posterFont } from "@/lib/poster-font";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import account from "@/components/account/account.module.css";
import styles from "./post.module.css";

function Page({ title, intro, children }) {
  return (
    <div className={`${account.page} ${posterFont.className}`}>
      <section className={`${account.hero} ${styles.hero}`}>
        <div className={account.art} aria-hidden="true">
          <span className={`${account.mark} ${styles.mark}`} />
        </div>
        <div className={`${account.intro} ${styles.intro}`}>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
      </section>
      <div className={styles.body}>{children}</div>
    </div>
  );
}

function Part({ title, about, children }) {
  return (
    <section className={`${account.step} ${styles.part}`}>
      <div className={account.heading}>
        <h2>{title}</h2>
        <p className={styles.about}>{about}</p>
      </div>
      <div className={account.fields}>{children}</div>
    </section>
  );
}

// One answer from a short list ({value: label}), every choice on show.
function Choice({ name, legend, options, value, onChange }) {
  return (
    <fieldset>
      <legend className={styles.choiceName}>{legend}</legend>
      <div className={styles.choices}>
        {Object.entries(options).map(([v, label]) => (
          <label key={v}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function PostJob() {
  const lock = usePressLock();
  const router = useRouter();
  const pathname = usePathname();
  const { user, signedOut, refetch: refetchUser } = useCurrentUser();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [postedJob, setPostedJob] = useState(null);
  const [skillInput, setSkillInput] = useState("");
  const [payoutOpen, setPayoutOpen] = useState(false);
  const hasPayoutAccount = !!user?.payout_account;
  const hasAutoPrompted = useRef(false);

  // A refused session goes to the login page rather than an error.
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [signedOut, router, pathname]);

  // Detect the missing payout account up front — before the user fills out
  // the whole form and gets surprised by it on submit — and prompt once per
  // visit. A manual "Add payout account" banner stays visible afterward in
  // case they dismiss the popup without adding one.
  useEffect(() => {
    if (user && !hasPayoutAccount && !hasAutoPrompted.current) {
      hasAutoPrompted.current = true;
      setPayoutOpen(true);
    }
  }, [user, hasPayoutAccount]);
  const [form, setForm] = useState({
    title: "",
    description: "",
    instrument: "",
    genre: "",
    location: "",
    budget: "",
    experience_level: "intermediate",
    duration: "less_than_1_week",
    project_type: "one_time",
    skills: [],
  });

  function addSkill() {
    const s = skillInput.trim();
    if (s && !form.skills.includes(s)) {
      setForm({ ...form, skills: [...form.skills, s] });
    }
    setSkillInput("");
  }

  function removeSkill(s) {
    setForm({ ...form, skills: form.skills.filter((x) => x !== s) });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const job = await apiPost("/jobs", { ...form, budget: parseFloat(form.budget) || 0 });
      toast.success("Your gig is live.");
      setPostedJob(job);
      window.scrollTo(0, 0);
    } catch (err) {
      if (err.code === "payment_required") {
        toast.error("You have a dispute settlement waiting to be paid — check your contracts and fund it before posting a new gig.");
      } else if (err.code === "payout_account_required") {
        toast.error("Add a payout account before posting a gig — it's what any future dispute refund would be paid back to.");
        setPayoutOpen(true);
      } else {
        toast.error(err.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  const typed = (field) => ({ id: field, value: form[field], onChange: (e) => set(field)(e.target.value) });

  if (postedJob) {
    return (
      <Page title="Your gig is live" intro="Musicians who match it are being told now. Nothing is paid until you hire someone.">
        <div className={styles.live}>
          <article className={styles.gig}>
            <div>
              <h2>{postedJob.title}</h2>
              <p>{postedJob.location}</p>
            </div>
            <div>
              <p className={styles.price}>{formatMoney(postedJob.budget)}</p>
              <p>Budget</p>
            </div>
          </article>
          <section className={styles.next}>
            <h2>What happens next</h2>
            <StepTrack steps={["Posted", "Hired", "Paid", "Done"]} done={1} label="Gig progress" />
            <ul>
              <li>Musicians apply with their price.</li>
              <li>You pick one and pay their price into escrow. That confirms the hire.</li>
              <li>When the work is done, you release the money to their bank with a code we email you.</li>
            </ul>
          </section>
          <button type="button" className={styles.button} onClick={() => router.push("/dashboard/client")}>
            Go to my gigs
          </button>
        </div>
      </Page>
    );
  }

  return (
    <Page title="Post a gig" intro="Tell Talent what you need for your event.">
      {/* Only once we know: saying it while the account loads would be wrong for most people. */}
      {user && !hasPayoutAccount && (
        <section className={styles.notice}>
          <div>
            <h2>Add a payout account before posting</h2>
            <p>It&apos;s where a dispute refund would be paid back to.</p>
          </div>
          <button type="button" className={styles.button} onClick={() => setPayoutOpen(true)}>
            Add payout account
          </button>
        </section>
      )}

      <form onSubmit={handleSubmit} className={styles.form}>
        <Part title="The gig" about="A clear title and a few details get better applications.">
          <div className={account.field}>
            <Label htmlFor="title">Title</Label>
            <Input {...typed("title")} required placeholder="Afrobeats guitarist for wedding reception" />
          </div>
          <div className={account.field}>
            <Label htmlFor="description">Description</Label>
            <Textarea {...typed("description")} required placeholder="Describe the event, date, and what you're looking for..." />
          </div>
        </Part>

        <Part title="Who you need" about="We tell musicians who match.">
          <div className={account.pair}>
            <div className={account.field}>
              <Label htmlFor="instrument">Instrument</Label>
              <Input {...typed("instrument")} required placeholder="Guitar" />
            </div>
            <div className={account.field}>
              <Label htmlFor="genre">Genre</Label>
              <Input {...typed("genre")} required placeholder="Afrobeats" />
            </div>
          </div>
          <Choice name="experience_level" legend="Experience level" options={JOB_EXPERIENCE_LABELS} value={form.experience_level} onChange={set("experience_level")} />
          <div className={account.field}>
            <Label htmlFor="skills">Skills (optional)</Label>
            <div className={styles.adder}>
              <Input
                id="skills"
                placeholder="e.g. Sight-reading"
                enterKeyHint="done"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSkill();
                  }
                }}
              />
              <button type="button" className={styles.button} onClick={addSkill}>
                Add
              </button>
            </div>
            {form.skills.length > 0 && (
              <div className={styles.skills}>
                {form.skills.map((s) => (
                  <button key={s} type="button" onClick={() => removeSkill(s)} aria-label={`Remove ${s}`}>
                    <span>{s}</span>
                    <X aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </Part>

        <Part title="The details" about="Where it is, how long it runs and what you can spend.">
          <div className={account.pair}>
            <div className={account.field}>
              <Label htmlFor="location">Location</Label>
              <Input {...typed("location")} required placeholder="Lagos" />
            </div>
            <div className={account.field}>
              <Label htmlFor="budget">Budget (₦)</Label>
              <CurrencyInput id="budget" required value={form.budget} onChange={set("budget")} />
            </div>
          </div>
          <Choice name="duration" legend="Duration" options={JOB_DURATION_LABELS} value={form.duration} onChange={set("duration")} />
          <Choice name="project_type" legend="Project type" options={JOB_PROJECT_TYPE_LABELS} value={form.project_type} onChange={set("project_type")} />
        </Part>

        <button type="submit" onClick={lock()} disabled={isSubmitting} className={`${account.save} ${styles.submit}`}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          Post gig
        </button>
      </form>

      <AddPayoutAccountModal role="client" open={payoutOpen} onOpenChange={setPayoutOpen} onSaved={refetchUser} />
    </Page>
  );
}
