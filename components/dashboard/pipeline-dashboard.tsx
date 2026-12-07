'use client'

import { useEffect, useRef, useState } from 'react'
import {
  initialEvents,
  initialZones,
  type PipelineEvent,
  type Zone,
  type ZoneStatus,
} from '@/lib/pipeline-data'
import { DashboardHeader } from './dashboard-header'
import { ZoneCard } from './zone-card'
import { EventLog } from './event-log'

const LOCAL_ESP32_URL = '/api/esp32'
const FAST_POLL_INTERVAL_MS = 1000
const MAX_EVENTS = 50
const LEAK_THRESHOLD = 5.0
const ZONE_NAMES_STORAGE_KEY = 'aquapulse-custom-zone-names-v1'

type StoredZoneMeta = Record<string, { label: string; name: string }>

type APIResponsePacket = {
  vibration?: number
  battery?: number
  leak_prob?: number
  rowId?: number
  status?: string
  error?: string
}


function formatTimestamp(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function createEvent(event: Omit<PipelineEvent, 'id' | 'timestamp'>): PipelineEvent {
  return {
    ...event,
    id: `live-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: formatTimestamp(new Date()),
  }
}

export function PipelineDashboard() {
  const [zones, setZones] = useState<Zone[]>(initialZones)
  const [customLabels, setCustomLabels] = useState<Record<string, string>>({})
  const [events, setEvents] = useState<PipelineEvent[]>(initialEvents)
  const previousStatus = useRef<Record<string, ZoneStatus>>(
    Object.fromEntries(initialZones.map((z) => [z.id, z.status])),
  )
  const lastErrorMessage = useRef<string | null>(null)
  const zonesRef = useRef<Zone[]>(initialZones)
  const customLabelsRef = useRef<Record<string, string>>({})

  const lastRowIdRef = useRef<number | null>(null)
  const lastChangeTimeRef = useRef<number>(Date.now())
  const isOfflineRef = useRef<boolean>(false)

  // 💾 Load saved custom zone/device names from browser storage on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ZONE_NAMES_STORAGE_KEY)
      if (!raw) return
      const saved = JSON.parse(raw) as StoredZoneMeta

      const nextLabels: Record<string, string> = {}
      const updatedZones = zonesRef.current.map((zone) => {
        const entry = saved[zone.id]
        if (entry?.label) nextLabels[zone.id] = entry.label
        return entry?.name ? { ...zone, name: entry.name } : zone
      })

      customLabelsRef.current = nextLabels
      setCustomLabels(nextLabels)
      zonesRef.current = updatedZones
      setZones(updatedZones)
    } catch {
      // Ignore malformed storage
    }
  }, [])

  // ✏️ Save renamed zone label & device name immediately
  const handleRenameZone = (zoneId: string, newLabel: string, newName: string) => {
    const nextLabels = { ...customLabelsRef.current, [zoneId]: newLabel }
    customLabelsRef.current = nextLabels
    setCustomLabels(nextLabels)

    const nextZones = zonesRef.current.map((zone) =>
      zone.id === zoneId ? { ...zone, name: newName } : zone,
    )
    zonesRef.current = nextZones
    setZones(nextZones)

    try {
      const payload: StoredZoneMeta = {}
      nextZones.forEach((z) => {
        payload[z.id] = {
          label: nextLabels[z.id] || `Zone ${String(z.index).padStart(2, '0')}`,
          name: z.name,
        }
      })
      window.localStorage.setItem(ZONE_NAMES_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Ignore storage quota errors
    }
  }

  // 📣 Safely send mobile & desktop notifications via Service Worker
  const sendDesktopNotification = (title: string, body: string) => {
    if ('Notification' in window && Notification.permission === 'granted') {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => {
            reg.showNotification(title, {
              body,
              icon: '/apple-icon.png',
              badge: '/apple-icon.png',
            })
          })
          .catch(() => {})
      }
    }
  }

  useEffect(() => {
    const pushEvents = (newEvents: PipelineEvent[]) => {
      if (newEvents.length === 0) return
      setEvents((current) => [...newEvents, ...current].slice(0, MAX_EVENTS))
    }

    const reportError = (message: string) => {
      if (lastErrorMessage.current === message) return
      lastErrorMessage.current = message
      pushEvents([createEvent({ level: 'alert', message })])
    }

    let cancelled = false
    let inFlight = false

    const pollLocalESP32 = async () => {
      if (inFlight) return
      inFlight = true

      try {
        const res = await fetch(`${LOCAL_ESP32_URL}?t=${Date.now()}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        })

        const data = (await res.json()) as APIResponsePacket
        if (cancelled) return

        if (!res.ok || data.error) {
          throw new Error(data.error || 'Server error fetching telemetry')
        }
        if (data.status === 'offline') {
  reportError('ESP32 device offline')
  return
}

        const now = Date.now()

        if (data.rowId !== undefined && data.rowId !== lastRowIdRef.current) {
          lastRowIdRef.current = data.rowId
          lastChangeTimeRef.current = now
        }

        const secondsSinceLastUpdate = (now - lastChangeTimeRef.current) / 1000
        if (secondsSinceLastUpdate >15) {
          throw new Error('ESP32 data stream is frozen (device offline)')
        }

        const transitions: PipelineEvent[] = []
        const wasOffline = isOfflineRef.current
        const zone1 = zonesRef.current.find((z) => z.index === 1)
        const zone1Label = (zone1 && customLabelsRef.current[zone1.id]) || 'Zone 1'
        const zone1Name = zone1?.name || 'Inlet'

        isOfflineRef.current = false
        if (lastErrorMessage.current || wasOffline) {
          lastErrorMessage.current = null
          transitions.push(
            createEvent({
              level: 'info',
              message: `Connection to ${zone1Label} (${zone1Name}) restored`,
            }),
          )
          sendDesktopNotification(
            `📡 ${zone1Label} Connected`,
            `Connection to ${zone1Name} monitoring sensor has been established.`,
          )
        }

              const nextZones = zonesRef.current.map((zone) => {
        // 📡 ZONE 1: Responds to your physical device dynamically
        if (zone.index === 1) {
          const vibrationValue = data.vibration ?? 0
          const batteryValue = data.battery ?? 0
          const leakProbValue = data.leak_prob ?? 0
          const status: ZoneStatus = vibrationValue > LEAK_THRESHOLD ? 'leak' : 'safe'
            const activeLabel = customLabelsRef.current[zone.id] || `Zone ${zone.index}`

            const prev = previousStatus.current[zone.id]
            if (prev !== status || wasOffline) {
              previousStatus.current[zone.id] = status
              if (!wasOffline) {
                transitions.push(
                  createEvent(
                    status === 'leak'
                      ? {
                          level: 'alert',
                          zone: activeLabel,
                          message: `🚨 LEAK DETECTED — ${zone.name} vibrating at ${vibrationValue} Hz`,
                        }
                      : {
                          level: 'info',
                          zone: activeLabel,
                          message: `✅ Status cleared — ${zone.name} reporting SAFE baseline`,
                        },
                  ),
                )

                if (status === 'leak') {
                  sendDesktopNotification(
                    `🚨 LEAK SUSPECTED — ${activeLabel}`,
                    `Warning: Vibration anomaly detected on ${zone.name} (${vibrationValue} Hz).`,
                  )
                } else {
                  sendDesktopNotification(
                    `✅ ${activeLabel} Clear`,
                    `${zone.name} pipeline metrics returned to safe baseline values.`,
                  )
                }
              }
            }

                      return {
            ...zone,
            status,
            batteryV: batteryValue,
            vibrationHz: vibrationValue,
            leakProb: leakProbValue,
          }
        }

        // 🛑 ZONE 2 & 3: Forced permanently offline regardless of success states
        previousStatus.current[zone.id] = 'offline'
        return {
          ...zone,
          status: 'offline' as ZoneStatus,
          vibrationHz: 0,
          batteryV: 0,
          leakProb: 0,
        }
      })


        zonesRef.current = nextZones
        setZones(nextZones)
        pushEvents(transitions.reverse())
      } catch (error: any) {
        if (cancelled) return

        const wasOnline = !isOfflineRef.current
        const zone1 = zonesRef.current.find((z) => z.index === 1)
        const zone1Label = (zone1 && customLabelsRef.current[zone1.id]) || 'Zone 1'
        const zone1Name = zone1?.name || 'Inlet'

        isOfflineRef.current = true
        reportError(`Offline: ${error.message || 'Check ESP32'}`)

        if (wasOnline) {
          sendDesktopNotification(
            `⚠️ NODE OFFLINE — ${zone1Label}`,
            `Telemetry stream frozen. ${zone1Name} pipeline sensor is unreachable.`,
          )
        }

        const offlineZones = zonesRef.current.map((zone) => {
          previousStatus.current[zone.id] = 'offline'
          return {
            ...zone,
            status: 'offline' as ZoneStatus,
            vibrationHz: 0,
            batteryV: 0,
          }
        })

        zonesRef.current = offlineZones
        setZones(offlineZones)
      } finally {
        inFlight = false
      }
    }

    pollLocalESP32()
    const interval = setInterval(pollLocalESP32, FAST_POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  const alertCount = zones.filter((z) => z.status === 'leak').length

    return (
    <main className="relative mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8 lg:gap-6 lg:px-8">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-primary/[0.07] blur-3xl" />
        <div
          className={`absolute -bottom-40 right-0 h-96 w-[36rem] rounded-full blur-3xl transition-colors duration-1000 ${
            alertCount > 0 ? 'bg-alert/[0.08]' : 'bg-safe/[0.07]'
          }`}
        />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--grid-line)_1px,transparent_1px),linear-gradient(to_bottom,var(--grid-line)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_80%)]" />
      </div>

      <DashboardHeader alertCount={alertCount} />

      <section aria-label="Pipeline monitoring zones" className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-5">
        {zones.map((zone) => (
          <ZoneCard
            key={zone.id}
            zone={zone}
            customLabel={customLabels[zone.id]}
            onRename={handleRenameZone}
          />
        ))}
      </section>

      <EventLog events={events} />
    </main>
  )
}
