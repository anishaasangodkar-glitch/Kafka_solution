"use client"

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import axios from "axios"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Activity, AlertTriangle, CheckCircle2, Clock, Database, RefreshCw, Zap, Wifi, WifiOff } from "lucide-react"
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3003"
const USER_SVC_URL = process.env.NEXT_PUBLIC_USER_SERVICE_URL || "http://localhost:3001"

const fetchMetrics = async () => {
  const res = await axios.get(`${API_URL}/metrics`)
  return res.data
}

const fetchEvents = async () => {
  const res = await axios.get(`${API_URL}/events`)
  return res.data
}

const fetchChaos = async () => {
  const res = await axios.get(`${USER_SVC_URL}/chaos`)
  return res.data
}

export default function Dashboard() {
  const queryClient = useQueryClient()

  const { data: metrics, isLoading: metricsLoading, isError: metricsError } = useQuery({
    queryKey: ["metrics"],
    queryFn: fetchMetrics,
    refetchInterval: 2000,
    retry: 3,
  })

  const { data: events, isLoading: eventsLoading } = useQuery({
    queryKey: ["events"],
    queryFn: fetchEvents,
    refetchInterval: 2000,
    retry: 3,
  })

  const { data: chaosStatus, refetch: refetchChaos, isError: chaosError } = useQuery({
    queryKey: ["chaos"],
    queryFn: fetchChaos,
    refetchInterval: 3000,
    retry: 2,
  })

  const toggleChaos = useMutation({
    mutationFn: () => axios.post(`${USER_SVC_URL}/toggle-chaos`),
    onSuccess: () => {
      refetchChaos()
      queryClient.invalidateQueries({ queryKey: ["chaos"] })
    }
  })

  const replayDlq = useMutation({
    mutationFn: () => axios.post(`${API_URL}/replay`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["metrics"] })
  })

  const isConnected = !metricsError

  const statCards = [
    {
      title: "Processed Events",
      value: metrics?.processed ?? 0,
      sub: `${metrics?.retries ?? 0} retries logged`,
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
      color: "text-emerald-400",
    },
    {
      title: "Failed (DLQ)",
      value: metrics?.failed ?? 0,
      sub: "Pending replay",
      icon: <AlertTriangle className="h-4 w-4 text-rose-400" />,
      color: "text-rose-400",
    },
    {
      title: "Duplicates Skipped",
      value: metrics?.duplicates ?? 0,
      sub: "Idempotency enforced",
      icon: <Activity className="h-4 w-4 text-violet-400" />,
      color: "text-violet-400",
    },
    {
      title: "Cache Hit Ratio",
      value: `${((metrics?.cacheHitRatio ?? 0) * 100).toFixed(1)}%`,
      sub: `${metrics?.cacheHits ?? 0} hits / ${metrics?.cacheMisses ?? 0} misses`,
      icon: <Database className="h-4 w-4 text-sky-400" />,
      color: "text-sky-400",
    },
    {
      title: "p95 Latency",
      value: `${metrics?.p95Latency ?? 0} ms`,
      sub: "Rolling 1000-event window",
      icon: <Clock className="h-4 w-4 text-amber-400" />,
      color: "text-amber-400",
    },
  ]

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-white font-sans">
      {/* Nav */}
      <header className="border-b border-white/10 bg-[#0d1220]/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="h-6 w-6 text-blue-400" />
            <span className="text-lg font-bold tracking-tight bg-gradient-to-r from-blue-400 to-violet-400 bg-clip-text text-transparent">
              StreamForge
            </span>
            <span className="text-xs text-white/40 ml-2 font-mono">Kafka Event Pipeline</span>
          </div>

          <div className="flex items-center gap-3">
            {/* Connection indicator */}
            <div className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full border ${isConnected ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-rose-500/30 bg-rose-500/10 text-rose-400'}`}>
              {isConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isConnected ? "Live" : "Disconnected"}
            </div>

            <Button
              variant={chaosStatus?.chaosEnabled ? "destructive" : "outline"}
              size="sm"
              onClick={() => toggleChaos.mutate()}
              disabled={toggleChaos.isPending || !!chaosError}
              className="gap-2"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              {chaosStatus?.chaosEnabled ? "Disable Chaos" : "Enable Chaos"}
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => replayDlq.mutate()}
              disabled={replayDlq.isPending}
              className="gap-2"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${replayDlq.isPending ? 'animate-spin' : ''}`} />
              {replayDlq.isPending ? "Replaying…" : "Replay DLQ"}
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">
        <div>
          <h1 className="text-2xl font-bold">Pipeline Metrics</h1>
          <p className="text-white/40 text-sm mt-1">Auto-refreshing every 2 seconds</p>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {statCards.map((card) => (
            <Card key={card.title} className="bg-[#0d1220] border-white/10 hover:border-white/20 transition-colors">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-medium text-white/60">{card.title}</CardTitle>
                {card.icon}
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${card.color}`}>
                  {metricsLoading ? <span className="inline-block w-12 h-7 bg-white/10 rounded animate-pulse" /> : card.value}
                </div>
                <p className="text-xs text-white/40 mt-1">{card.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Charts + Events */}
        <div className="grid grid-cols-1 lg:grid-cols-7 gap-6">
          {/* Throughput chart */}
          <Card className="lg:col-span-4 bg-[#0d1220] border-white/10">
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-white/80">Throughput / second</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={metrics?.history || []}>
                    <defs>
                      <linearGradient id="throughputGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ffffff15" />
                    <XAxis
                      dataKey="time"
                      stroke="#ffffff30"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={30}
                    />
                    <YAxis
                      stroke="#ffffff30"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `${v}/s`}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0d1220', border: '1px solid #ffffff20', borderRadius: '8px' }}
                      itemStyle={{ color: '#60a5fa' }}
                      labelStyle={{ color: '#ffffff60' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="throughput"
                      stroke="#3b82f6"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Recent events */}
          <Card className="lg:col-span-3 bg-[#0d1220] border-white/10">
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-white/80">Recent Enriched Events</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {eventsLoading && Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex flex-col gap-1">
                    <div className="h-3 bg-white/10 rounded animate-pulse w-3/4" />
                    <div className="h-3 bg-white/10 rounded animate-pulse w-1/2" />
                  </div>
                ))}

                {!eventsLoading && events?.slice(0, 8).map((event: any) => (
                  <div key={event.eventId} className="flex items-start justify-between gap-2 py-2 border-b border-white/5 last:border-0">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">
                        User {event.userId}
                        <span className="ml-1 text-white/30 font-normal text-xs">· {event.name}</span>
                      </p>
                      <p className="text-xs text-white/30 font-mono truncate">{event.eventId}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge
                        variant={event.source === 'cache' ? 'secondary' : 'outline'}
                        className={`text-[10px] ${event.source === 'cache' ? 'bg-sky-500/20 text-sky-400 border-sky-500/30' : 'bg-violet-500/20 text-violet-400 border-violet-500/30'}`}
                      >
                        {event.source}
                      </Badge>
                      <span className="text-[10px] text-white/30 flex items-center gap-0.5">
                        <Clock className="h-2.5 w-2.5" />
                        {event.latency_ms}ms
                      </span>
                    </div>
                  </div>
                ))}

                {!eventsLoading && !events?.length && (
                  <div className="text-sm text-white/30 text-center py-8">
                    <Activity className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    No events yet — pipeline starting up…
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Chaos mode status banner */}
        {chaosStatus?.chaosEnabled && (
          <div className="flex items-center gap-3 bg-rose-500/10 border border-rose-500/30 rounded-lg px-4 py-3 text-rose-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="text-sm font-medium">Chaos Mode Active — User Service randomly failing (80% error rate). Events will DLQ and can be replayed.</span>
          </div>
        )}
      </main>
    </div>
  )
}
