import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Logo } from "@/components/brand/logo";
import { Blank, CopiedPage, Stroke } from "@/components/landing/copied-page";
import { Replay } from "@/components/landing/replay";
import { StepsDemo } from "@/components/landing/steps-demo";
import { Button } from "@/components/ui/button";
import { currentSession } from "@/server/auth";

export default async function Home() {
  if (await currentSession()) redirect("/locker");
  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="relative z-20 mx-auto flex h-18 max-w-[1320px] items-center justify-between px-5 sm:px-10">
        <Link href="/" aria-label="Stepwise home">
          <Logo />
        </Link>
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="text-ink">
            <Link href="/sign-in">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/sign-up">Get started</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1320px] gap-14 px-5 pb-24 pt-8 sm:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12 lg:pb-32 lg:pt-14">
          <div className="lg:pt-10">
            <h1 className="font-display text-headline leading-[0.95] text-ink sm:text-display-md xl:text-display">
              Only the parts you <span className="hl">have to do.</span>
            </h1>
            <p className="mt-7 max-w-[34rem] text-lead leading-relaxed text-ink-muted">
              Upload the long lab manual. Stepwise turns it into the shortest list of steps, asks
              for each answer once, then hands back the original file with every answer in its
              blank, ready to submit.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button asChild size="lg" className="h-14 px-6 text-lead">
                <Link href="/sign-up">
                  Create your Lab Locker
                  <ArrowRight />
                </Link>
              </Button>
              <p className="text-small text-ink-muted">3 labs a month free. Word or PDF.</p>
            </div>
          </div>

          <div className="relative lg:-mr-24 xl:-mr-40">
            <Replay>
              <CopiedPage className="max-w-[760px] lg:max-w-none" tilt={-1.5}>
                <p className="text-center text-lead font-bold text-[#4a4a48] sm:text-lead">
                  Lab 4: Acid-Base Titration
                </p>
                <p className="mt-3 text-center text-caption">
                  Name: <Blank width="9em" /> Section: <Blank width="4em" /> Date:{" "}
                  <Blank width="5em" />
                </p>
                <p className="mt-5 font-bold text-[#5e5e5b]">Introduction</p>
                <p>
                  In this experiment you will determine the concentration of an unknown sodium
                  hydroxide (NaOH) solution by titrating it against a standard solution of potassium
                  hydrogen phthalate (KHP). Titration is a quantitative technique in which a
                  solution of known concentration is added to a solution of unknown concentration
                  until the reaction between them is complete, as signalled by an indicator.
                </p>
                <p className="mt-4 font-bold text-[#5e5e5b]">Safety</p>
                <p>
                  <Stroke order={0} pink>
                    Wear safety goggles at all times. Sodium hydroxide is corrosive;
                  </Stroke>{" "}
                  rinse any skin contact with water for 15 minutes and notify your TA.
                </p>
                <p className="mt-4 font-bold text-[#5e5e5b]">Procedure</p>
                <p>
                  Obtain about 100 mL of the unknown NaOH solution in a clean, dry beaker.{" "}
                  <Stroke order={1}>Rinse the burette twice with 5 mL portions</Stroke> of the NaOH
                  solution, then fill it.{" "}
                  <Stroke order={2}>Record the initial burette reading</Stroke> in the data table.{" "}
                  <Stroke order={3}>Weigh approximately 0.5 g of KHP</Stroke> into a 250 mL
                  Erlenmeyer flask. <Stroke order={4}>Record the exact mass.</Stroke> Dissolve the
                  KHP in 50 mL of distilled water and add 3 drops of indicator.{" "}
                  <Stroke order={5}>Titrate until a faint pink color persists</Stroke> for 30
                  seconds. Record the final reading.
                </p>
                <p className="mt-4 font-bold text-[#5e5e5b]">Analysis</p>
                <p>
                  4. Calculate the molarity of NaOH for each trial and the average molarity.
                  <br />
                  Average molarity of NaOH: <Blank width="7em" /> M
                </p>
              </CopiedPage>
            </Replay>
          </div>
        </section>

        <section className="border-t border-ink bg-surface-sunken">
          <div className="mx-auto max-w-[1320px] px-5 py-20 sm:px-10 lg:py-28">
            <h2 className="max-w-3xl font-display text-page leading-[1] sm:text-headline">
              The highlights become your steps.
            </h2>
            <p className="mt-5 max-w-2xl text-lead leading-relaxed text-ink-muted">
              Short, ordered, one at a time, on your phone at the bench or your laptop at home.
              Steps that need an answer ask for it right there. You can start the first section
              while the rest of the manual is still being read.
            </p>
            <div className="mt-14">
              <StepsDemo />
            </div>
          </div>
        </section>

        <section className="border-t border-ink">
          <div className="mx-auto grid max-w-[1320px] items-center gap-14 px-5 py-20 sm:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:py-28">
            <div>
              <h2 className="font-display text-page leading-[1] sm:text-headline">
                Finish, and the original comes back filled in.
              </h2>
              <p className="mt-5 max-w-xl text-lead leading-relaxed text-ink-muted">
                Stepwise writes every answer into the manual your course gave you, in its own
                blanks, tables, checkboxes and PDF form fields. Same file, same name, same fonts. No
                watermark and nothing that says Stepwise.
              </p>
              <ul className="mt-8 grid gap-3 text-body text-ink">
                {[
                  "Word manuals download as Word, or as PDF if you'd rather",
                  "Unsure where an answer goes? It asks you instead of guessing",
                  "Reopen a finished lab, change an answer, and finish again",
                ].map((line) => (
                  <li key={line} className="flex gap-3">
                    <Check className="mt-0.5 size-5 shrink-0 text-pen" strokeWidth={2.5} />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
            <figure>
              <CopiedPage tilt={0.8}>
                <p className="text-center font-bold text-[#4a4a48]">
                  Biology 210 · Lab 6: Enzyme Activity
                </p>
                <div className="mt-5 grid gap-2.5 font-sans text-caption text-[#5e5e5b]">
                  {[
                    ["Name", "Maya Okafor"],
                    ["Temperature of water bath (C)", "37"],
                    ["Time to color change at pH 5 (s)", "142"],
                    ["Time to color change at pH 7 (s)", "58"],
                    ["Time to color change at pH 9 (s)", "96"],
                    ["Optimal pH observed", "7"],
                    ["Did the negative control change color?", "No"],
                  ].map(([label, value]) => (
                    <FormField key={label} label={label ?? ""} value={value ?? ""} />
                  ))}
                  <div>
                    <p>Explain how pH affects enzyme activity:</p>
                    <p className="mt-1.5 min-h-16 border border-[#a9a9a6] px-2 py-1.5 text-body leading-snug text-[#1f3fcf]">
                      Activity peaked at pH 7. Further from it, the enzyme&apos;s shape changes and
                      the substrate binds less well, so the color change took longer.
                    </p>
                  </div>
                </div>
              </CopiedPage>
              <figcaption className="mt-5 text-caption text-ink-muted">
                A sample fillable PDF with example answers in its own form fields.
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="border-t border-ink">
          <dl className="mx-auto max-w-[1320px] px-5 py-6 sm:px-10">
            {[
              {
                term: "A guide, not a ghostwriter",
                body: "Stepwise tells you what to do and where each answer goes. It never makes up data or answers graded questions for you. Calculations are opt-in, use your own numbers, and always show the formula.",
              },
              {
                term: "Every safety note survives",
                body: "Cautions from the manual stay on the steps they belong to, word for word, marked so you can't miss them.",
              },
              {
                term: "On a lab computer",
                body: "Give a lab a room code and a secret question, then open just that lab on any computer without signing in.",
              },
              {
                term: "Private by default",
                body: "Your manuals and answers are yours. They're never used to train AI models and never shared with other students.",
              },
            ].map((item) => (
              <div
                key={item.term}
                className="grid gap-2 border-b border-line py-8 last:border-b-0 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12"
              >
                <dt className="font-display text-title-lg leading-tight">{item.term}</dt>
                <dd className="max-w-2xl text-lead leading-relaxed text-ink-muted">{item.body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="bg-hl text-hl-ink">
          <div className="mx-auto flex max-w-[1320px] flex-col items-start gap-8 px-5 py-20 sm:px-10 md:flex-row md:items-end md:justify-between lg:py-24">
            <h2 className="max-w-3xl font-display text-page leading-[0.95] sm:text-display-sm">
              Bring the manual. Leave with it done.
            </h2>
            <Link
              href="/sign-up"
              className="inline-flex h-14 shrink-0 items-center gap-2 bg-ink px-6 text-lead font-semibold text-paper transition-colors hover:bg-[#333] dark:bg-[#141414] dark:text-white"
            >
              Create your Lab Locker
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-ink">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-5 py-8 text-small text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <Logo />
          <p>
            Already have a room code?{" "}
            <Link href="/join" className="font-medium text-pen underline">
              Open a lab
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}

/** One field of a fillable PDF form, with the answer typed into it. */
function FormField({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
      <span>{label.endsWith("?") ? label : `${label}:`}</span>
      <span className="h-7 border border-[#a9a9a6] px-2 text-body leading-7 text-[#1f3fcf]">
        {value}
      </span>
    </div>
  );
}
