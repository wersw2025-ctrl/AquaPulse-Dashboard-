import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import * as webpush from 'web-push'

// ✅ CONFIGURATION DEFINITIONS
const SUPABASE_URL = 'https://jejxifxvgllognjpynqc.supabase.co'
const SUPABASE_ANON_KEY = 'sb_publishable_U7pUJSL9uLKsCHgqcDi_3Q_ffDSTrOT'

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// ✅ NATIVE WEB PUSH (VAPID) SETUP
if (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    'mailto:alerts@aquapulse.app',
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  )
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

const OFFLINE_THRESHOLD_SECONDS = 30
const LEAK_THRESHOLD = 5.0

async function sendMobilePushNotification(title: string, message: string) {
  try {
    const { data: subs, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')

    if (error || !subs || subs.length === 0) return

    const payload = JSON.stringify({
      title,
      body: message,
      url: 'https://aqua-pulse-dashboard.vercel.app/',
    })

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          )
        } catch (err: any) {
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await supabase
              .from('push_subscriptions')
              .delete()
              .eq('endpoint', sub.endpoint)
          }
        }
      })
    )
  } catch (err) {
    console.error('Notification dispatch crash:', err)
  }
}

// 📡 CLOUD WEBHOOK HANDLER: Fires automatically when a new row arrives
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const latestRecord = body.record

    if (!latestRecord) {
      return new NextResponse('No webhook record context found', { status: 200 })
    }

    const currentVibration = latestRecord.vibration ?? 0
    const isCurrentLeak = currentVibration > LEAK_THRESHOLD

    // Fetch persistent database tracker states
    const { data: stateTrackers } = await supabase.from('alert_state').select('*')
    const leakState = stateTrackers?.find((s) => s.id === 'leak')
    const powerState = stateTrackers?.find((s) => s.id === 'power')

    // 🚨 1. LEAK ALERT (Fires ONCE when crossing above 5.0 from safe)
    if (isCurrentLeak && leakState?.status_value !== 'leaking') {
      await supabase
        .from('alert_state')
        .upsert({ id: 'leak', status_value: 'leaking', last_notified_id: latestRecord.id })

      await sendMobilePushNotification(
        '🚨 CRITICAL LEAK SUSPECTED',
        `Zone 1 Pipe Anomaly! Vibration levels spiking at ${currentVibration} Hz.`
      )
    }
    // ✅ 2. LEAK SAFE STATUS CLEAR (Fires ONCE when dropping back <= 5.0)
    else if (!isCurrentLeak && leakState?.status_value === 'leaking') {
      await supabase
        .from('alert_state')
        .upsert({ id: 'leak', status_value: 'safe', last_notified_id: latestRecord.id })

      await sendMobilePushNotification(
        '✅ ZONE 1 SAFE STATUS CLEAR',
        `Pipeline monitor metrics stabilized safely at ${currentVibration} Hz.`
      )
    }

    // 🟢 3. POWERED ON ALERT
    if (powerState?.status_value === 'offline') {
      await supabase
        .from('alert_state')
        .upsert({ id: 'power', status_value: 'online', last_notified_id: latestRecord.id })

      await sendMobilePushNotification(
        '🔌 SYSTEM POWERED ON',
        '🟢 Zone 1 Telemetry Online: Connection established and system power verified.'
      )
    }

    return new NextResponse(JSON.stringify({ success: true }), { status: 200 })
  } catch (error: any) {
    return new NextResponse(JSON.stringify({ error: error.message }), { status: 500 })
  }
}

// 💻 WEB DASHBOARD HANDLER: Provides the frontend stream interface
export async function GET() {
  try {
    const { data: records, error } = await supabase
      .from('telemetry')
      .select('created_at, id, vibration, battery, leak_prob')
      .order('id', { ascending: false })
      .limit(1)

    if (error || !records || records.length === 0) {
      throw new Error('No telemetry data available')
    }

    const latestRecord = records[0]
    const currentLogTime = latestRecord.created_at
      ? new Date(latestRecord.created_at).getTime()
      : Date.now()
    const timeSinceLastUpdateSeconds = (Date.now() - currentLogTime) / 1000
    const isOffline = timeSinceLastUpdateSeconds > OFFLINE_THRESHOLD_SECONDS

    // Read power state tracker from the database
    const { data: powerState } = await supabase
      .from('alert_state')
      .select('status_value, last_notified_id')
      .eq('id', 'power')
      .single()

    if (isOffline) {
      // 🔴 4. POWERED OFF ALERTS (Triggers once when silence window crosses)
      if (
        powerState?.status_value !== 'offline' &&
        powerState?.last_notified_id !== latestRecord.id
      ) {
        await supabase
          .from('alert_state')
          .upsert({ id: 'power', status_value: 'offline', last_notified_id: latestRecord.id })

        await sendMobilePushNotification(
          '🔌 SYSTEM POWERED OFF',
          '🔴 Warning: Zone 1 Telemetry Offline. Sensor transmission dropped.'
        )
      }
    }

    return new NextResponse(
      JSON.stringify({
        vibration: latestRecord.vibration,
        battery: latestRecord.battery,
        leak_prob: latestRecord.leak_prob ?? 0,
        rowId: latestRecord.id,
        alertFired: (latestRecord.vibration ?? 0) > LEAK_THRESHOLD,
        status: isOffline ? 'offline' : 'online',
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        },
      }
    )
  } catch (error: any) {
    return new NextResponse(JSON.stringify({ error: error.message }), { status: 500 })
  }
}
