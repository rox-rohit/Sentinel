import { HelpCircle, X } from 'lucide-react'
import { useEffect, useState } from 'react'

/**
 * Plain-language help for people who do not work in condition monitoring.
 *
 * Every term the console shows in capitals or as a number is explained here in
 * ordinary words, so the dashboard can be understood without a glossary open in
 * another tab. It stays a drawer: no wizard, no tour, nothing to dismiss before
 * the data is usable.
 */

interface Entry {
  term: string
  plain: string
}

const BASICS: { title: string; body: string }[] = [
  {
    title: 'What this app does',
    body: 'It reads the sensor data coming off your machines, then tells you three things: how healthy each machine is right now, roughly how much running time it has left, and whether anything looks unusual enough to check.',
  },
  {
    title: 'Start with three screens',
    body: 'All machines shows every machine and its health. Live readings plays back a machine’s recent readings one step at a time so you can see it change. What to fix first puts the work in order when you have limited time or budget.',
  },
  {
    title: 'Nothing here is a guess by hand',
    body: 'Every number comes from the machine data and the trained models behind it. Where an estimate could be wrong, the app shows a range instead of a single number.',
  },
]

const TERMS: Entry[] = [
  {
    term: 'Health score',
    plain: 'A 0–100 summary of how close a machine runs to its own normal. 100 is the machine’s healthy state, lower means further away from it. 80 and above is healthy, 60–79 worth watching, 40–59 a warning, below 40 critical.',
  },
  {
    term: 'Life left (RUL)',
    plain: 'An estimate of how many running cycles the machine has before it needs attention. "RUL" simply stands for "remaining useful life". The range next to it is the honest uncertainty: the true answer is expected to fall inside it.',
  },
  {
    term: 'Cycle',
    plain: 'One run of the machine, from start-up to shut-down — a flight for an engine, a batch for a compressor. All life estimates are counted in cycles, not days, because that is how the data is recorded.',
  },
  {
    term: 'Unusual behaviour (anomaly)',
    plain: 'A score for how unlike the machine’s normal pattern the latest readings are. A higher number means stranger behaviour. It answers "is this odd?", not "will it break?" — a machine can behave oddly and still be fine.',
  },
  {
    term: 'Digital twin',
    plain: 'A stand-in copy of one real machine inside the app. You feed it readings, and it compares them with that machine’s healthy baseline and reports health, drift and life left. It is a model of the machine, not a live wiring diagram of it.',
  },
  {
    term: 'Baseline',
    plain: 'The healthy reference for one machine: the typical value and normal spread of each sensor while it was running well. "How far from normal" is measured against this, so a noisy old machine is judged against its own history, not against a brand-new one.',
  },
  {
    term: 'Chance of trouble within 30 cycles',
    plain: 'How likely it is that the machine reaches the end of its useful life within the next 30 cycles, based on how wrong similar past estimates turned out to be. It is a probability, so 20% means one chance in five — not "it will fail".',
  },
  {
    term: 'Replay',
    plain: 'Recorded readings played back at a chosen speed, like a recording of the machine’s last run. Pausing or speeding up changes only how fast you watch; it never changes the data or the estimates.',
  },
  {
    term: 'Why it says this',
    plain: 'Which sensors pushed a prediction up or down. It explains the model’s reasoning. It is not proof of a physical cause — a sensor that matters to the model still needs a person to check the machine.',
  },
  {
    term: 'Up to date / Saved results',
    plain: 'The small label at the top says whether the app is reading live values from the service right now, or showing the last saved set of results because the service cannot be reached. Saved results are clearly older — the time is shown with them.',
  },
]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-accent)]">{title}</h3>
      {children}
    </section>
  )
}

export function HelpDrawer() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-[7px] border border-[var(--color-line)] px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-[var(--color-line-strong)] hover:text-fg"
        title="What the numbers mean"
      >
        <HelpCircle className="size-3.5" />
        <span className="hidden sm:inline">Help</span>
      </button>

      {open && (
        <>
          <button
            className="fixed inset-0 z-40 bg-black/60"
            onClick={() => setOpen(false)}
            aria-label="Close help"
          />
          <aside
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-[var(--color-line)] bg-[var(--color-bg-deep)]"
            aria-label="Help and plain-language explanations"
          >
            <header className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-3">
              <div>
                <div className="text-[13px] font-medium text-fg">What the numbers mean</div>
                <div className="text-[10.5px] text-faint">Plain explanations, no jargon required</div>
              </div>
              <button onClick={() => setOpen(false)} aria-label="Close help" className="text-faint hover:text-fg">
                <X className="size-4" />
              </button>
            </header>

            <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
              <Section title="The short version">
                <div className="space-y-3">
                  {BASICS.map((entry) => (
                    <div key={entry.title} className="raised px-3 py-2.5">
                      <div className="text-[11.5px] font-medium text-fg">{entry.title}</div>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{entry.body}</p>
                    </div>
                  ))}
                </div>
              </Section>

              <Section title="Words used in the app">
                <dl className="space-y-3">
                  {TERMS.map((entry) => (
                    <div key={entry.term}>
                      <dt className="text-[11.5px] font-medium text-fg">{entry.term}</dt>
                      <dd className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{entry.plain}</dd>
                    </div>
                  ))}
                </dl>
              </Section>

              <Section title="Reading a screen">
                <p className="text-[11.5px] leading-relaxed text-muted">
                  A big number with a small note under it is a single fact about the machine. A line going
                  right is time moving forward. Red means act soon, amber means keep an eye on it, and the
                  quieter colours mean nothing needs doing.
                </p>
              </Section>
            </div>
          </aside>
        </>
      )}
    </>
  )
}
