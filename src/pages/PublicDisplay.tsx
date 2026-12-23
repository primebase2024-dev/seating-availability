import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
//import logoUrl from '../assets/logo.png'

const DEFAULT_TENANT_ID = '2a84f748-353a-4f1d-b2d0-6d57130792e2'
const SLIDE_DURATION = 8000
const LOGO_URL = '/logo.png'

interface ColumnData {
  id: string
  kode: string
  nama_display: string
  baris: number
  kolom: string
  status: string
  jumlah_tersedia: number
}

interface AreaData {
  id: string
  nama: string
  urutan: number
  columns: ColumnData[]
}

// ============================================================
// 🎨 THEME CONFIG — 'auto' adalah tema meta (resolve ke dark/light)
// ============================================================
type Theme = 'dark' | 'light' | 'blue' | 'auto'
type ResolvedTheme = 'dark' | 'light' | 'blue' // tema yang benar-benar di-render

interface ThemeColors {
  bgPrimary: string
  bgSecondary: string
  bgTertiary: string
  bgCard: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  textAccent: string
  border: string
  borderStrong: string
  headerBg: string
  footerBg: string
  altarBg: string
  altarText: string
  emptyBg: string
  emptyText: string
  badgeBg: string
  badgeBorder: string
}

const THEMES: Record<ResolvedTheme, ThemeColors> = {
  dark: {
    bgPrimary: '#020617', bgSecondary: '#0f172a', bgTertiary: '#1e293b', bgCard: '#0f172a',
    textPrimary: '#f1f5f9', textSecondary: '#e2e8f0', textMuted: '#94a3b8', textAccent: '#60a5fa',
    border: '#334155', borderStrong: '#475569', headerBg: '#0f172a', footerBg: '#0f172a',
    altarBg: '#e2e8f0', altarText: '#0f172a', emptyBg: 'rgba(2, 6, 23, 0.5)', emptyText: '#334155',
    badgeBg: 'rgba(15, 23, 42, 0.8)', badgeBorder: 'rgba(21, 128, 61, 0.5)',
  },
  light: {
    bgPrimary: '#f8fafc', bgSecondary: '#ffffff', bgTertiary: '#f1f5f9', bgCard: '#ffffff',
    textPrimary: '#0f172a', textSecondary: '#1e293b', textMuted: '#64748b', textAccent: '#2563eb',
    border: '#e2e8f0', borderStrong: '#cbd5e1', headerBg: '#ffffff', footerBg: '#ffffff',
    altarBg: '#0f172a', altarText: '#ffffff', emptyBg: 'rgba(241, 245, 249, 0.8)', emptyText: '#cbd5e1',
    badgeBg: 'rgba(255, 255, 255, 0.9)', badgeBorder: 'rgba(21, 128, 61, 0.3)',
  },
  blue: {
    bgPrimary: '#0c1e3f', bgSecondary: '#152d5c', bgTertiary: '#1e3a6e', bgCard: '#152d5c',
    textPrimary: '#e0ecff', textSecondary: '#c7d9f5', textMuted: '#8aa8d4', textAccent: '#60a5fa',
    border: '#2a4a82', borderStrong: '#3b5f9e', headerBg: '#152d5c', footerBg: '#152d5c',
    altarBg: '#e0ecff', altarText: '#0c1e3f', emptyBg: 'rgba(12, 30, 63, 0.5)', emptyText: '#2a4a82',
    badgeBg: 'rgba(21, 45, 92, 0.85)', badgeBorder: 'rgba(96, 165, 250, 0.4)',
  },
}

const THEME_LABELS: Record<Theme, string> = {
  auto: '🌗 Auto',
  dark: '🌙 Dark',
  light: '☀️ Light',
  blue: '💙 Blue',
}

// Urutan cycle saat tekan T: auto → dark → light → blue → auto
const THEME_ORDER: Theme[] = ['auto', 'dark', 'light', 'blue']

const THEME_STORAGE_KEY = 'sktd-theme'

// ✅ Helper aman baca localStorage (mode incognito bisa throw)
function readStoredTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY) as Theme | null
    return saved && THEME_ORDER.includes(saved) ? saved : 'auto'
  } catch {
    return 'auto'
  }
}
function writeStoredTheme(t: Theme) {
  try { localStorage.setItem(THEME_STORAGE_KEY, t) } catch { /* ignore */ }
}
// ✅ Helper deteksi preferensi OS (guard SSR / browser lama)
function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export default function PublicDisplay() {
  const { eventId } = useParams<{ eventId: string }>()
  const [searchParams] = useSearchParams()
  const tenantId: string = searchParams.get('t') || DEFAULT_TENANT_ID
  const isLiveMode = eventId === 'live'

  const [eventName, setEventName] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [eventStatus, setEventStatus] = useState<string>('draft')
  const [areas, setAreas] = useState<AreaData[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [showHeader, setShowHeader] = useState(true)
  const [showFooter, setShowFooter] = useState(true)

  // ✅ THEME: 'theme' = pilihan user (bisa 'auto'); 'systemDark' = preferensi OS
  const [theme, setTheme] = useState<Theme>(readStoredTheme)
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark)

  // ✅ RESOLVE: 'auto' → dark/light sesuai OS; lainnya → langsung
  const resolvedTheme: ResolvedTheme = theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme
  const colors = THEMES[resolvedTheme]

  // Persist tema saat berubah
  useEffect(() => { writeStoredTheme(theme) }, [theme])

  // ✅ LIVE UPDATE: dengar perubahan preferensi OS (HP ganti night mode)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    // addEventListener didukung modern; fallback addListener untuk browser TV lama
    if (mq.addEventListener) mq.addEventListener('change', handler)
    else mq.addListener(handler)
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', handler)
      else mq.removeListener(handler)
    }
  }, [])

  const [currentIndex, setCurrentIndex] = useState(0)
  const [targetEventId, setTargetEventId] = useState<string | null>(null)

  async function resolveActiveEventId(): Promise<string | null> {
    const { data, error } = await supabase
      .from('misa_events')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) {
      console.error('Error resolving active event:', error)
      return null
    }
    return data?.id ?? null
  }

  async function fetchData(id: string) {
    try {
      setLoading(prev => areas.length === 0 ? true : prev)
      setError(null)

      const { data: eventData, error: eventError } = await supabase
        .from('misa_events')
        .select('nama, tanggal, waktu, status')
        .eq('id', id)
        .single()
      if (eventError) throw eventError
      if (eventData) {
        setEventName(eventData.nama ?? '')
        setEventDate(eventData.tanggal ?? '')
        setEventTime(eventData.waktu ?? '')
        setEventStatus(eventData.status ?? 'draft')
      }

      const { data: activeConfig, error: configError } = await supabase
        .from('event_area_config')
        .select('area_id')
        .eq('event_id', id)
        .eq('is_active', true)
      if (configError) throw configError

      if (!activeConfig || activeConfig.length === 0) {
        setAreas([])
        setLastUpdate(new Date())
        setLoading(false)
        return
      }

      const activeAreaIds = activeConfig.map(c => c.area_id)

      const { data: areaDetails, error: areaError } = await supabase
        .from('seating_areas')
        .select('*')
        .in('id', activeAreaIds)
      if (areaError) throw areaError

      const areaMap = new Map<string, { nama: string; urutan: number }>()
      if (areaDetails) {
        areaDetails.forEach((area: any) => {
          const id = area.id || area['id '] || area.area_id
          const rawNama = area.nama || area['nama '] || 'Area Tanpa Nama'
          const nama = String(rawNama).trim()
          const urutan = area.urutan ?? area['urutan '] ?? 999
          if (id) areaMap.set(id, { nama, urutan })
        })
      }

      const { data: colsData, error: colsError } = await supabase
        .from('seating_columns')
        .select(`id, area_id, kode, nama_display, baris, kolom, visible_in_display, is_available, seating_status (status, jumlah_tersedia)`)
        .in('area_id', activeAreaIds)
        .eq('is_available', true)
        .eq('visible_in_display', true)
        .order('baris', { ascending: true })
        .order('kolom', { ascending: true })
      if (colsError) throw colsError

      if (colsData) {
        const grouped: Record<string, AreaData> = {}
        colsData.forEach((col: any) => {
          const areaInfo = areaMap.get(col.area_id) || { nama: 'Area Lain', urutan: 999 }
          const areaId = col.area_id
          const status = col.seating_status?.[0] || { status: 'available', jumlah_tersedia: -1 }
          if (!grouped[areaId]) {
            grouped[areaId] = { id: areaId, nama: areaInfo.nama, urutan: areaInfo.urutan, columns: [] }
          }
          grouped[areaId].columns.push({
            id: col.id, kode: col.kode, nama_display: col.nama_display || col.kode,
            baris: col.baris || 1, kolom: col.kolom || col.kode,
            status: status.status, jumlah_tersedia: status.jumlah_tersedia
          })
        })
        const finalAreas = Object.values(grouped).sort((a, b) => a.urutan - b.urutan)
        setAreas(finalAreas)
        setLastUpdate(new Date())
      }
    } catch (err: any) {
      console.error('Error fetching data:', err)
      setError('Gagal memuat data. Mencoba lagi...')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!eventId) return
    const currentEventId: string = eventId
    const currentIsLive = currentEventId === 'live'
    let mounted = true

    async function init() {
      if (currentIsLive) {
        const activeId = await resolveActiveEventId()
        if (!mounted) return
        setTargetEventId(activeId)
        if (activeId) {
          await fetchData(activeId)
        } else {
          setLoading(false)
          setError('Belum ada event yang aktif untuk paroki ini.')
        }
      } else {
        setTargetEventId(currentEventId)
        await fetchData(currentEventId)
      }
    }
    init()

    const interval = setInterval(async () => {
      if (!mounted) return
      if (currentIsLive) {
        const activeId = await resolveActiveEventId()
        if (activeId) { setTargetEventId(activeId); await fetchData(activeId) }
      } else {
        await fetchData(currentEventId)
      }
    }, 5000)

    return () => { mounted = false; clearInterval(interval) }
  }, [eventId])

  // ✅ KEYBOARD: H (header), F (footer), T (cycle tema)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') setShowHeader(prev => !prev)
      if (e.key === 'f' || e.key === 'F') setShowFooter(prev => !prev)
      if (e.key === 't' || e.key === 'T') {
        setTheme(prev => {
          const idx = THEME_ORDER.indexOf(prev)
          return THEME_ORDER[(idx + 1) % THEME_ORDER.length]
        })
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (areas.length <= 1) return
    const timer = setInterval(() => {
      setCurrentIndex(prev => (prev + 1) % areas.length)
    }, SLIDE_DURATION)
    return () => clearInterval(timer)
  }, [areas.length])

  function getStatusColor(status: string) {
    switch (status) {
      case 'full': return 'bg-red-600 text-white'
      case 'limited': return 'bg-yellow-500 text-black'
      case 'unavailable': return 'bg-slate-600 text-slate-300'
      default: return 'bg-emerald-600 text-white'
    }
  }

  function getStatusText(col: ColumnData) {
    if (col.status === 'full') return 'PENUH'
    if (col.status === 'limited') return `SISA ${col.jumlah_tersedia}`
    if (col.status === 'unavailable') return 'TUTUP'
    return 'TERSEDIA'
  }

  function generateGrid(columns: ColumnData[]) {
    if (columns.length === 0) return null
    const maxBaris = Math.max(...columns.map(c => c.baris))
    const kolomList = [...new Set(columns.map(c => c.kolom))].sort()
    return { maxBaris, kolomList }
  }

  const safeIndex = areas.length > 0 ? currentIndex % areas.length : 0

  // ✅ Label tema dengan info hasil resolve saat 'auto'
  const themeLabel = theme === 'auto'
    ? `🌗 Auto (${systemDark ? '🌙' : '☀️'})`
    : THEME_LABELS[theme]

  if (loading && areas.length === 0) {
    return (
      <div className="h-screen flex items-center justify-center" style={{ backgroundColor: colors.bgPrimary }}>
        <h1 className="text-2xl md:text-4xl font-bold animate-pulse" style={{ color: colors.textMuted }}>Memuat Data Kursi...</h1>
      </div>
    )
  }

  return (
    <div
      className="h-screen flex flex-col overflow-hidden transition-colors duration-300"
      style={{
        backgroundColor: colors.bgPrimary,
        color: colors.textPrimary,
        ['--bg-primary' as string]: colors.bgPrimary,
        ['--bg-secondary' as string]: colors.bgSecondary,
        ['--bg-tertiary' as string]: colors.bgTertiary,
        ['--text-primary' as string]: colors.textPrimary,
        ['--text-secondary' as string]: colors.textSecondary,
        ['--text-muted' as string]: colors.textMuted,
        ['--text-accent' as string]: colors.textAccent,
        ['--border' as string]: colors.border,
        ['--border-strong' as string]: colors.borderStrong,
      }}
    >

      {/* STATUS GUARD */}
      {!isLiveMode && eventStatus && eventStatus !== 'active' && (
        <div className="fixed inset-0 z-50 backdrop-blur flex items-center justify-center p-6" style={{ backgroundColor: colors.bgPrimary + 'f0' }}>
          <div className="rounded-2xl p-8 md:p-12 max-w-lg text-center shadow-2xl border" style={{ backgroundColor: colors.bgSecondary, borderColor: colors.border }}>
            <div className="text-6xl mb-4">{eventStatus === 'completed' ? '🕊️' : '⏳'}</div>
            <h2 className="text-2xl md:text-3xl font-black mb-2" style={{ color: colors.textPrimary }}>
              {eventStatus === 'completed' ? 'Misa Telah Selesai' : 'Misa Belum Dimulai'}
            </h2>
            <p style={{ color: colors.textMuted }}>{eventName}</p>
            <p className="text-sm mb-6" style={{ color: colors.textMuted }}>{eventDate} • Pukul {eventTime}</p>
            <a
              href={`/display/live?t=${tenantId}`}
              className="inline-block px-6 py-3 text-white font-bold rounded-lg hover:opacity-90 transition"
              style={{ backgroundColor: colors.textAccent }}
            >
              📺 Lihat Misa yang Sedang Berlangsung
            </a>
          </div>
        </div>
      )}

      {/* HEADER */}
      {showHeader && (
        <header className="p-3 md:p-5 text-center shadow-lg z-20 border-b transition-all duration-300 flex-shrink-0" style={{ backgroundColor: colors.headerBg, borderColor: colors.border }}>
          <h1 className="text-lg md:text-3xl font-bold tracking-wide mb-1" style={{ color: colors.textAccent }}>KETERSEDIAAN TEMPAT DUDUK</h1>
          {/* ✅ Logo di POJOK KIRI (besar) + teks event BENAR-BENAR center (grid 3 kolom) */}
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2 mt-1">
            {/* Kolom 1: logo kiri — HP saja */}
            <img
              src={LOGO_URL}
              alt="Logo Paroki"
              className="w-16 h-16 md:hidden object-contain rounded-full bg-white/90 p-1 shadow-md shrink-0"
              draggable={false}
              onError={(e) => console.error('❌ LOGO GAGAL LOAD:', LOGO_URL, e)}
            />

            {/* Kolom 2: teks event — center penuh di kolom tengah */}
            <h2
              className="text-base md:text-2xl font-semibold text-center leading-tight"
              style={{ color: colors.textSecondary }}
            >
              {eventName || 'Event Tidak Ditemukan'}
            </h2>

            {/* Kolom 3: SPACER kanan (sama lebar logo) → agar teks kolom-2 center terhadap layar, bukan terhadap sisa ruang */}
            <div className="w-16 h-16 md:hidden" aria-hidden="true" />
          </div>
          <p className="text-xs md:text-lg mt-1" style={{ color: colors.textMuted }}>{eventDate} | Pukul {eventTime}</p>
          {isLiveMode && (
            <span className="block text-[10px] md:text-xs mt-1 font-mono" style={{ color: colors.textAccent }}>
              📡 Mode LIVE — otomatis mengikuti event aktif
            </span>
          )}
          {lastUpdate && (
            <p className="text-[10px] md:text-sm mt-1" style={{ color: colors.textMuted }}>Update terakhir: {lastUpdate.toLocaleTimeString('id-ID')}</p>
          )}
          {error && (
            <p className="text-xs md:text-sm mt-1 animate-pulse text-red-400">⚠️ {error}</p>
          )}
        </header>
      )}

      {/* MAIN */}
      <main className="flex-1 min-h-0 relative w-full overflow-hidden">
        {/* ✅ WATERMARK LOGO — TV/desktop, di ATAS card (z-40), pojok kanan bawah */}
        <div className="hidden md:flex absolute bottom-4 right-4 z-40 pointer-events-none select-none">
          <img
            src={LOGO_URL}
            alt="Logo Paroki"
            aria-hidden="true"
            className="w-28 lg:w-40 xl:w-52 opacity-20 drop-shadow-lg"
            draggable={false}
            onError={(e) => console.error('❌ LOGO GAGAL:', LOGO_URL, e)}
          />
        </div>
        {/* OVERLAY: badge status (kiri) + tema & counter (kanan) */}
        <div className="absolute top-3 left-3 right-3 z-30 flex items-start justify-between gap-2 pointer-events-none">
          {eventStatus === 'active' && (
            <div className="inline-flex items-center gap-2 text-xs md:text-sm font-bold text-green-400 rounded-full border shadow-lg px-3 py-1.5" style={{ backgroundColor: colors.badgeBg, borderColor: colors.badgeBorder }}>
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
              SEDANG BERLANGSUNG
            </div>
          )}
          {eventStatus === 'completed' && (
            <div className="inline-flex items-center gap-2 text-xs md:text-sm font-bold rounded-full border shadow-lg px-3 py-1.5" style={{ backgroundColor: colors.badgeBg, borderColor: colors.border, color: colors.textMuted }}>
              SELESAI
            </div>
          )}
          {eventStatus === 'draft' && (
            <div className="inline-flex items-center gap-2 text-xs md:text-sm font-bold text-yellow-500 rounded-full border shadow-lg px-3 py-1.5" style={{ backgroundColor: colors.badgeBg, borderColor: 'rgba(234, 179, 8, 0.5)' }}>
              DRAFT
            </div>
          )}

          <div className="flex items-center gap-2">
            {/* ✅ Tombol tema: klik untuk cycle, tampilkan hasil resolve saat auto */}
            <button
              onClick={() => {
                const idx = THEME_ORDER.indexOf(theme)
                setTheme(THEME_ORDER[(idx + 1) % THEME_ORDER.length])
              }}
              className="pointer-events-auto inline-flex items-center gap-1 text-xs font-bold rounded-full border shadow-lg px-3 py-1.5 hover:scale-105 transition"
              style={{ backgroundColor: colors.badgeBg, borderColor: colors.border, color: colors.textSecondary }}
              title="Ganti tema (tekan T): Auto → Dark → Light → Blue"
            >
              {themeLabel}
            </button>

            {areas.length > 0 && (
              <div className="hidden md:inline-flex rounded-lg px-4 py-2 text-sm md:text-base border font-mono" style={{ backgroundColor: 'rgba(0,0,0,0.6)', borderColor: colors.border, color: colors.textSecondary }}>
                {safeIndex + 1} / {areas.length}
              </div>
            )}
          </div>
        </div>

        {/* MOBILE VIEW */}
        <div className="block md:hidden h-full overflow-y-auto px-4 pt-14 pb-24 space-y-6">
          {areas.length === 0 ? (
            <div className="text-center text-lg mt-10" style={{ color: colors.textMuted }}>Belum ada Area yang diaktifkan.</div>
          ) : (
            areas.map((area) => {
              const grid = generateGrid(area.columns)
              return (
                <div key={area.id} className="rounded-xl p-4 shadow-xl border" style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}>
                  <h1 className="text-xl font-bold text-center mb-4 border-b pb-2" style={{ color: colors.textAccent, borderColor: colors.border }}>{area.nama}</h1>
                  <div className="rounded-lg px-4 py-2 mb-4 mx-auto w-fit shadow-lg flex items-center gap-2" style={{ backgroundColor: colors.altarBg, color: colors.altarText }}>
                    <div className="text-xl">✝️</div><div className="font-bold">ALTAR</div>
                  </div>
                  {grid && (
                    <div className="overflow-x-auto pb-2">
                      <table className="border-collapse w-fit mx-auto">
                        <thead>
                          <tr>
                            <th className="border px-2 py-1 text-xs font-bold" style={{ borderColor: colors.border, backgroundColor: colors.bgTertiary, color: colors.textMuted }}></th>
                            {grid.kolomList.map(k => (<th key={k} className="border px-3 py-1 text-xs font-bold min-w-[40px]" style={{ borderColor: colors.border, backgroundColor: colors.bgTertiary, color: colors.textSecondary }}>{k}</th>))}
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from({ length: grid.maxBaris }, (_, i) => i + 1).map(b => (
                            <tr key={b}>
                              <td className="border px-2 py-1 text-xs font-bold text-center" style={{ borderColor: colors.border, backgroundColor: colors.bgTertiary, color: colors.textMuted }}>{b}</td>
                              {grid.kolomList.map(k => {
                                const col = area.columns.find(c => c.baris === b && c.kolom === k)
                                return (
                                  <td key={`${b}-${k}`} className="border p-1" style={{ borderColor: colors.border }}>
                                    {col ? (
                                      <div className={`rounded p-2 flex flex-col items-center justify-center shadow-sm ${getStatusColor(col.status)}`}>
                                        <span className="text-[10px] font-bold opacity-80 leading-none mb-1">{col.nama_display}</span>
                                        <span className="text-[10px] font-bold leading-none">{getStatusText(col)}</span>
                                      </div>
                                    ) : (
                                      <div className="rounded p-2 flex items-center justify-center min-h-[30px]" style={{ backgroundColor: colors.emptyBg }}>
                                        <span className="text-xs" style={{ color: colors.emptyText }}>-</span>
                                      </div>
                                    )}
                                  </td>
                                )
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>

        {/* DESKTOP / TV VIEW */}
        <div className="hidden md:flex h-full w-full relative">
          <div
            className="flex transition-transform duration-700 ease-in-out h-full w-full"
            style={{ transform: `translateX(-${safeIndex * 100}%)` }}
          >
            {areas.map((area) => {
              const grid = generateGrid(area.columns)
              return (
                <div key={area.id} className="w-full h-full flex-shrink-0 flex items-center justify-center p-6 overflow-auto">
                  <div className="rounded-2xl p-6 md:p-10 shadow-2xl border max-w-full" style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}>
                    <h3 className="text-3xl md:text-5xl font-bold text-center mb-6" style={{ color: colors.textAccent }}>{area.nama}</h3>
                    <div className="rounded-lg px-8 py-3 mb-8 mx-auto w-fit shadow-lg text-center" style={{ backgroundColor: colors.altarBg, color: colors.altarText }}>
                      <div className="text-3xl mb-1">✝️</div>
                      <div className="font-bold text-xl">ALTAR</div>
                    </div>
                    {grid && (
                      <div className="overflow-x-auto">
                        <table className="border-collapse w-fit mx-auto">
                          <thead>
                            <tr>
                              <th className="border px-4 py-2 text-sm font-bold" style={{ borderColor: colors.borderStrong, backgroundColor: colors.bgTertiary, color: colors.textMuted }}></th>
                              {grid.kolomList.map(k => (
                                <th key={k} className="border px-6 py-2 text-xl font-bold min-w-[120px]" style={{ borderColor: colors.borderStrong, backgroundColor: colors.bgTertiary, color: colors.textSecondary }}>{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from({ length: grid.maxBaris }, (_, i) => i + 1).map(b => (
                              <tr key={b}>
                                <td className="border px-4 py-3 text-xl font-bold text-center min-w-[50px]" style={{ borderColor: colors.borderStrong, backgroundColor: colors.bgTertiary, color: colors.textMuted }}>{b}</td>
                                {grid.kolomList.map(k => {
                                  const col = area.columns.find(c => c.baris === b && c.kolom === k)
                                  return (
                                    <td key={`${b}-${k}`} className="border p-2" style={{ borderColor: colors.borderStrong }}>
                                      {col ? (
                                        <div className={`rounded-lg p-4 flex flex-col items-center justify-center shadow-md ${getStatusColor(col.status)}`}>
                                          <span className="text-xs font-medium opacity-80 mb-1">KOLOM</span>
                                          <span className="text-2xl font-black mb-1">{col.nama_display}</span>
                                          <span className="text-sm font-bold tracking-wider">{getStatusText(col)}</span>
                                        </div>
                                      ) : (
                                        <div className="rounded-lg p-4 flex items-center justify-center min-h-[90px]" style={{ backgroundColor: colors.emptyBg }}>
                                          <span className="text-2xl" style={{ color: colors.emptyText }}>-</span>
                                        </div>
                                      )}
                                    </td>
                                  )
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </main>

      {/* FOOTER */}
      {showFooter && (
        <footer className="border-t p-3 md:p-4 z-20 flex-shrink-0" style={{ backgroundColor: colors.footerBg, borderColor: colors.border }}>
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-3 md:gap-6">
            <div className="flex flex-wrap justify-center gap-4 md:gap-6 text-xs md:text-sm font-semibold" style={{ color: colors.textSecondary }}>
              <div className="flex items-center gap-2"><div className="w-4 h-4 md:w-5 md:h-5 rounded bg-emerald-600"></div>Tersedia</div>
              <div className="flex items-center gap-2"><div className="w-4 h-4 md:w-5 md:h-5 rounded bg-yellow-500"></div>Hampir Penuh</div>
              <div className="flex items-center gap-2"><div className="w-4 h-4 md:w-5 md:h-5 rounded bg-red-600"></div>Penuh</div>
            </div>
            <div className="flex flex-wrap justify-center items-center gap-4 md:gap-8 text-xs md:text-sm">
              <span className="flex items-center gap-2 font-mono" style={{ color: '#34d399' }}>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                Area Aktif: {areas.length} Ruang
              </span>
              {areas.length > 0 && (
                <span className="font-medium flex items-center gap-2" style={{ color: colors.textAccent }}>
                  ▶ Sedang tampil: {areas[safeIndex]?.nama}
                </span>
              )}
              <span className="hidden md:flex items-center gap-2" style={{ color: colors.textMuted }}>
                <kbd className="px-2 py-0.5 rounded border font-mono text-xs" style={{ backgroundColor: colors.bgTertiary, borderColor: colors.border }}>H</kbd> header
                <kbd className="px-2 py-0.5 rounded border font-mono text-xs" style={{ backgroundColor: colors.bgTertiary, borderColor: colors.border }}>F</kbd> footer
                <kbd className="px-2 py-0.5 rounded border font-mono text-xs" style={{ backgroundColor: colors.bgTertiary, borderColor: colors.border }}>T</kbd> tema
              </span>
            </div>
          </div>
        </footer>
      )}
    </div>
  )
}