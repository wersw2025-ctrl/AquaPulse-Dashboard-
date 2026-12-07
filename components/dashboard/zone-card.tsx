'use client'

import { Activity, BatteryMedium, BrainCircuit, Check, Pencil, Radio } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  BATTERY_MAX_V,
  BATTERY_MIN_V,
  VIBRATION_THRESHOLD_HZ,
  type Zone,
} from '@/lib/pipeline-data'
import { StatusRing } from './status-ring'

const VIBRATION_SCALE_HZ = 60
const BATTERY_SEGMENTS = 10

function clampPercent(value: number) {
  return Math.min(100, Math.max(0, value))
}

function MetricTile({
  icon,
  label,
  value,
  unit,
  className,
  children,
}: {
  icon: ReactNode
  label: string
  value: string
  unit: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl bg-secondary p-3 transition-colors duration-300 hover:bg-accent',
        className,
      )}
    >

      <dt className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-md bg-card text-primary shadow-sm dark:bg-primary/15 dark:shadow-none">
          {icon}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {label}
        </span>
      </dt>
      <dd className="flex flex-col gap-2.5">
        <span className="flex items-baseline gap-1">
          <span
            key={value}
            className="inline-block animate-value-in font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground"
          >
            {value}
          </span>
          <span className="text-[11px] font-medium text-muted-foreground">{unit}</span>
        </span>
        {children}
      </dd>
    </div>
  )
}

export function ZoneCard({
  zone,
  customLabel,
  onRename,
}: {
  zone: Zone
  customLabel?: string
  onRename?: (zoneId: string, newLabel: string, newName: string) => void
}) {
  const isLeak = zone.status === 'leak'
  const isOffline = zone.status === 'offline'
    const leakProbPct = clampPercent(Math.round(zone.leakProb ?? 0))
  const highLeakRisk = leakProbPct >= 75
  const moderateLeakRisk = leakProbPct >= 45 && leakProbPct < 75


  const defaultLabel = `Zone ${String(zone.index).padStart(2, '0')}`
  const displayLabel = customLabel || defaultLabel

  const [editingField, setEditingField] = useState<'label' | 'name' | null>(null)
  const [draftLabel, setDraftLabel] = useState(displayLabel)
  const [draftName, setDraftName] = useState(zone.name)

  useEffect(() => {
    setDraftLabel(displayLabel)
  }, [displayLabel])

  useEffect(() => {
    setDraftName(zone.name)
  }, [zone.name])

  const commitEdit = () => {
    const cleanLabel = draftLabel.trim() || defaultLabel
    const cleanName = draftName.trim() || zone.name
    setDraftLabel(cleanLabel)
    setDraftName(cleanName)
    setEditingField(null)
    onRename?.(zone.id, cleanLabel, cleanName)
  }

  const vibrationPct = clampPercent((zone.vibrationHz / VIBRATION_SCALE_HZ) * 100)
  const thresholdPct = (VIBRATION_THRESHOLD_HZ / VIBRATION_SCALE_HZ) * 100

  // 🔋 DYNAMIC BATTERY LIFE CALCULATION: Scales exactly between 3.0V (0%) and 4.2V (100%)
  const batteryPct = clampPercent(
    ((zone.batteryV - BATTERY_MIN_V) / (BATTERY_MAX_V - BATTERY_MIN_V)) * 100,
  )
  const litSegments = Math.round((batteryPct / 100) * BATTERY_SEGMENTS)
  const batteryLow = batteryPct < 25

  return (
    <article
      aria-labelledby={`${zone.id}-title`}
      className={cn(
        'surface group relative flex flex-col gap-5 overflow-hidden rounded-2xl p-5 transition-all duration-500 ease-out hover:-translate-y-0.5 hover:shadow-lg sm:p-6',
        isOffline && 'opacity-75 grayscale-[20%]',
        isLeak && 'border-alert/50 shadow-[0_12px_32px_-12px_color-mix(in_oklch,var(--alert)_40%,transparent)]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-1 transition-colors duration-700',
          isOffline ? 'bg-muted' : isLeak ? 'bg-alert' : 'bg-gradient-to-r from-primary to-safe',
        )}
      />

      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {/* ✏️ EDITABLE TOP ZONE LABEL (e.g., ZONE 01 -> FLOOR 1) */}
          {editingField === 'label' ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                onBlur={commitEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitEdit()
                  if (e.key === 'Escape') {
                    setDraftLabel(displayLabel)
                    setEditingField(null)
                  }
                }}
                maxLength={24}
                autoFocus
                aria-label="Edit zone label"
                className="w-full max-w-[160px] rounded border border-primary/50 bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-primary outline-none focus:ring-1 focus:ring-primary"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={commitEdit}
                className="rounded p-0.5 text-primary hover:bg-primary/15"
                aria-label="Save zone label"
              >
                <Check className="size-3" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <span
                onClick={() => setEditingField('label')}
                title="Click to rename zone label"
                className="cursor-pointer truncate text-[10px] font-semibold uppercase tracking-[0.22em] text-primary hover:underline"
              >
                {displayLabel}
              </span>
              <button
                type="button"
                onClick={() => setEditingField('label')}
                aria-label={`Rename ${displayLabel}`}
                className="rounded p-0.5 text-muted-foreground/60 opacity-100 transition hover:bg-secondary hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
              >
                <Pencil className="size-2.5" />
              </button>
            </div>
          )}

          {/* ✏️ EDITABLE DEVICE LOCATION TITLE (e.g., Inlet -> Kitchen Sink) */}
          {editingField === 'name' ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitEdit()
                  if (e.key === 'Escape') {
                    setDraftName(zone.name)
                    setEditingField(null)
                  }
                }}
                maxLength={28}
                autoFocus
                aria-label="Edit device name"
                className="w-full max-w-[200px] rounded-md border border-primary/50 bg-secondary px-2 py-0.5 text-lg font-semibold tracking-tight text-foreground outline-none focus:ring-1 focus:ring-primary"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={commitEdit}
                className="rounded-md p-1 text-primary hover:bg-primary/15"
                aria-label="Save device name"
              >
                <Check className="size-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <h2
                id={`${zone.id}-title`}
                onClick={() => setEditingField('name')}
                title="Click to rename device location"
                className="cursor-pointer truncate text-lg font-semibold tracking-tight text-foreground hover:text-primary/90"
              >
                {zone.name}
              </h2>
              <button
                type="button"
                onClick={() => setEditingField('name')}
                aria-label={`Rename ${zone.name}`}
                className="rounded-md p-1 text-muted-foreground/60 opacity-100 transition hover:bg-secondary hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
              >
                <Pencil className="size-3.5" />
              </button>
            </div>
          )}
        </div>

        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-surface-border bg-secondary px-2.5 py-1 font-mono text-[11px]',
            isOffline ? 'text-muted-foreground line-through' : 'text-muted-foreground',
          )}
        >
          <Radio className="size-3" aria-hidden="true" />
          {zone.sensorId}
        </span>
      </header>

      <div className="flex justify-center py-1">
        <StatusRing status={zone.status} />
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:gap-4">
        <MetricTile
          icon={<Activity className="size-3.5" />}
          label="Vibration"
          value={isOffline ? '—' : zone.vibrationHz.toFixed(1)}
          unit="Hz"
        >
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted/30">
            {!isOffline && (
              <>
                <div
                  className={cn(
                    'absolute bottom-0 left-0 top-0 transition-all duration-500',
                    isLeak ? 'bg-alert' : 'bg-primary',
                  )}
                  style={{ width: `${vibrationPct}%` }}
                />
                <div
                  className="absolute bottom-0 top-0 w-0.5 bg-alert/80"
                  style={{ left: `${thresholdPct}%` }}
                />
              </>
            )}
          </div>
        </MetricTile>

                <MetricTile
          icon={<BatteryMedium className="size-3.5" />}
          label="Battery"
          value={isOffline ? '—' : zone.batteryV.toFixed(2)}
          unit="V"
        >
          <div className="flex gap-0.5">
            {Array.from({ length: BATTERY_SEGMENTS }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  'h-1.5 flex-1 rounded-sm transition-colors duration-300',
                  isOffline
                    ? 'bg-muted/20'
                    : i < litSegments
                    ? batteryLow
                      ? 'animate-pulse bg-alert'
                      : 'bg-safe'
                    : 'bg-muted/30',
                )}
              />
            ))}
          </div>
        </MetricTile>
                <MetricTile
          className="col-span-2"
          icon={<BrainCircuit className="size-3.5" />}
          label="AI Leak Probability"
          value={isOffline ? '-' : String(leakProbPct)}
          unit="%"
        >
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted/30">
            {!isOffline && (
              <div
                className={cn(
                  'absolute bottom-0 left-0 top-0 transition-all duration-500',
                  highLeakRisk
                    ? 'bg-alert'
                    : moderateLeakRisk
                      ? 'bg-amber-500'
                      : 'bg-primary',
                )}
                style={{ width: `${leakProbPct}%` }}
              />
            )}
          </div>
        </MetricTile>

      </dl>

      <footer className="mt-1 flex items-center justify-between border-t border-surface-border pt-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/60">
        <span>Feed · zone-{zone.index}-leak</span>
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              'size-1.5 rounded-full',
              isOffline
                ? 'bg-muted-foreground/40'
                : isLeak
                ? 'animate-pulse bg-alert'
                : 'animate-pulse bg-safe',
            )}
          />
          <span>{isOffline ? 'Offline' : 'Live'}</span>
        </div>
      </footer>
    </article>
  )
}
