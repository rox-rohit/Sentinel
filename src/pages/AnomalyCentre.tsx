import { ScanLine } from 'lucide-react'

import { AlertInbox } from '../components/alerts/AlertInbox'
import { BarsChart } from '../components/charts/Charts'
import { Badge, Label } from '../components/ui/Badge'
import { PageHeader, Note } from '../components/ui/PageHeader'
import { Panel } from '../components/ui/Panel'
import { Stat } from '../components/ui/Stat'
import { useData } from '../lib/data-context'
import { number } from '../lib/format'

export function AnomalyCentre() {
  const { data, source } = useData()
  const centre = data.anomalies
  const histogram = centre.score_histogram.counts.map((count, index) => ({
    score: ((centre.score_histogram.edges[index] + centre.score_histogram.edges[index + 1]) / 2).toFixed(1),
    rows: count,
  }))

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Watch · Something looks off"
        title="Something looks off"
        description={`How unlike their own normal pattern each machine's recent readings are. A high number means the behaviour is strange — worth a look, not proof of a fault. ${centre.summary.ensemble}`}
        actions={<Badge tone="neutral">{number(centre.scored_rows, 0)} scored cycles</Badge>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {(['normal', 'low', 'medium', 'high', 'critical'] as const).map((severity) => (
          <Stat
            key={severity}
            label={severity}
            value={centre.severity_distribution[severity] ?? 0}
            tone={severity === 'critical' || severity === 'high' ? 'bad' : severity === 'medium' ? 'warn' : 'default'}
            icon={<ScanLine className="size-4" />}
            hint={
              centre.summary.thresholds[severity] !== undefined
                ? `score ≥ ${number(centre.summary.thresholds[severity], 2)}`
                : 'highest band'
            }
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Panel title="Score distribution" subtitle="Ensemble score across every scored cycle (clipped at 5)">
          <BarsChart data={histogram} xKey="score" yKey="rows" height={220} color="var(--chart-1)" />
        </Panel>

        <Panel title="Most affected sensors" subtitle="How often each channel is among an asset's top deviations">
          <div className="space-y-2.5">
            {centre.affected_sensors.map((entry) => {
              const max = centre.affected_sensors[0]?.assets || 1
              return (
                <div key={entry.sensor}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="truncate text-muted">{entry.sensor}</span>
                    <span className="numeric text-fg">{entry.assets}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--track)]">
                    <div className="h-full rounded-full bg-[var(--color-warn)]"
                      style={{ width: `${Math.max(3, (entry.assets / max) * 100)}%` }} />
                  </div>
                </div>
              )
            })}
            {centre.affected_sensors.length === 0 && <p className="text-[11px] text-muted">No attributed anomalies.</p>}
          </div>
          <div className="mt-4 border-t border-[var(--color-line)] pt-3 text-[11px] text-muted">
            <div className="flex justify-between"><span>Detectors fitted on</span>
              <span className="numeric">{number(centre.summary.fit_rows, 0)} healthy rows</span></div>
            <div className="mt-1 flex justify-between"><span>Healthy mean score</span>
              <span className="numeric">{number(centre.summary.healthy_score_mean, 2)}</span></div>
          </div>
        </Panel>
      </div>

      <AlertInbox fallback={centre.recent} live={source === 'live'} />

      <Panel title="Severity calibration" subtitle="Percentile cuts of the healthy score distribution">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2 text-[11px]">
            {Object.entries(centre.summary.thresholds).map(([band, threshold]) => (
              <div key={band} className="flex items-center justify-between rounded-[7px] border border-[var(--color-line)] px-2.5 py-1.5">
                <span className="capitalize text-muted">{band}</span>
                <span className="numeric text-fg">{number(threshold, 2)}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            {centre.summary.limitations.map((limitation) => (
              <Note key={limitation}>{limitation}</Note>
            ))}
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Label>Method</Label>
          <span className="text-[11px] text-muted">
            IsolationForest (full feature set) · LOF (compact degradation subset) · PCA reconstruction error,
            each normalised to its healthy p99 and averaged.
          </span>
        </div>
      </Panel>
    </div>
  )
}
