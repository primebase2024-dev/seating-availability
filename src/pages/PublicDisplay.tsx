import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// ============================================================
// 🏛️ MULTI-TENANT CONFIG
// ============================================================
// Strategi: query param `?t={tenantId}` di URL.
// Contoh: /display/live?t=2a84f748-353a-4f1d-b2d0-6d57130792e2
//
// Untuk produksi multi-paroki sejati, pertimbangkan:
//   - Subdomain per paroki: harapanindah.gerejakatolik.workers.dev
//   - Path: /display/{tenantId}/live
//
// Default di bawah hanya fallback jika ?t= tidak diberikan.
const DEFAULT_TENANT_ID = '2a84f748-353a-4f1d-b2d0-6d57130792e2'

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

// ⏱️ Durasi setiap ruang tampil (8 detik)
const SLIDE_DURATION = 8000

export default function PublicDisplay() {
  const { eventId } = useParams<{ eventId: string }>()
  const [searchParams] = useSearchParams()

  // ✅ Multi-tenant: ambil tenant dari query param, fallback ke default
  const tenantId: string = searchParams.get('t') || DEFAULT_TENANT_ID

  // ✅ Mode live: URL = /display/live
  const isLiveMode = eventId === 'live'

  const [eventName, setEventName] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [eventStatus, setEventStatus] = useState<string>('draft')
  const [areas, setAreas] = useState<AreaData[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Toggle Header
  const [showHeader, setShowHeader] = useState(true)

  // Carousel State
  const [currentIndex, setCurrentIndex] = useState(0)

  // ID event yang benar-benar di-fetch (hasil resolve saat mode live)
  const [targetEventId, setTargetEventId] = useState<string | null>(null)

  // ============================================================
  // 1. RESOLVE EVENT AKTIF (untuk mode live)
  // ============================================================
  async function resolveActiveEventId(): Promise<string | null> {
    const { data, error } = await supabase
      .from('misa_events')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) {
      console.error('Error resolving active event:', error)
      return null
    }
    return data?.id ?? null
  }

  // ============================================================
  // 2. FETCH DATA (menerima id event sebagai parameter)
  // ============================================================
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
        // ✅ Fix TS: eventData.status bisa undefined → fallback 'draft'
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
            grouped[areaId] = {
              id: areaId,
              nama: areaInfo.nama,
              urutan: areaInfo.urutan,
              columns: []
            }
          }

          grouped[areaId].columns.push({
            id: col.id,
            kode: col.kode,
            nama_display: col.nama_display || col.kode,
            baris: col.baris || 1,
            kolom: col.kolom || col.kode,
            status: status.status,
            jumlah_tersedia: status.jumlah_tersedia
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

  // ============================================================
  // 3. USE EFFECT UTAMA (resolve + polling)
  // ============================================================
  useEffect(() => {
    // ✅ Guard: eventId bisa undefined dari useParams
    if (!eventId) return

    // ✅ Narrowing: simpan ke variabel lokal agar TS yakin tidak undefined di closure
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
        if (activeId) {
          setTargetEventId(activeId)
          await fetchData(activeId)
        }
      } else {
        await fetchData(currentEventId)
      }
    }, 5000)

    return () => {
      mounted = false
      clearInterval(interval)
    }
  }, [eventId])

  // ============================================================
  // 4. TOMBOL 'H' UNTUK HIDE/SHOW HEADER
  // ============================================================
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setShowHeader(prev => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // ============================================================
  // 5. AUTO-ROTATE CAROUSEL
  // ============================================================
  useEffect(() => {
    if (areas.length <= 1) return
    const timer = setInterval(() => {
      setCurrentIndex(prev => (prev + 1) % areas.length)
    }, SLIDE_DURATION)
    return () => clearInterval(timer)
  }, [areas.length])

  // ============================================================
  // HELPER
  // ============================================================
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

  // ============================================================
  // RENDER
  // ============================================================
  if (loading && areas.length === 0) {
    return (
      <div className="h-screen bg-slate-950 flex items-center justify-center">
        <h1 className="text-2xl md:text-4xl font-bold text-slate-300 animate-pulse">Memuat Data Kursi...</h1>
      </div>
    )
  }

  return (
    // ✅ FIX FOOTER: h-screen (bukan min-h-screen) + overflow-hidden di root
    <div className="h-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">

      {/* STATUS GUARD: Overlay jika event spesifik TIDAK aktif */}
      {!isLiveMode && eventStatus && eventStatus !== 'active' && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur flex items-center justify-center p-6">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-8 md:p-12 max-w-lg text-center shadow-2xl">
            <div className="text-6xl mb-4">
              {eventStatus === 'completed' ? '🕊️' : '⏳'}
            </div>
            <h2 className="text-2xl md:text-3xl font-black text-slate-100 mb-2">
              {eventStatus === 'completed' ? 'Misa Telah Selesai' : 'Misa Belum Dimulai'}
            </h2>
            <p className="text-slate-400 mb-1">{eventName}</p>
            <p className="text-sm text-slate-500 mb-6">{eventDate} • Pukul {eventTime}</p>
            <a
              href={`/display/live?t=${tenantId}`}
              className="inline-block px-6 py-3 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700 transition"
            >
              📺 Lihat Misa yang Sedang Berlangsung
            </a>
          </div>
        </div>
      )}

      {/* HEADER */}
      {showHeader && (
        <header className="bg-slate-900 p-3 md:p-5 text-center shadow-lg z-20 border-b border-slate-800 transition-all duration-300 flex-shrink-0">
          <h1 className="text-lg md:text-3xl font-bold tracking-wide mb-1 text-blue-400">KETERSEDIAAN TEMPAT DUDUK</h1>
          <h2 className="text-base md:text-2xl font-semibold text-slate-200">{eventName || 'Event Tidak Ditemukan'}</h2>
          <p className="text-xs md:text-lg text-slate-400 mt-1">{eventDate} | Pukul {eventTime}</p>

          {eventStatus === 'active' && (
            <span className="inline-flex items-center gap-1 text-xs md:text-sm font-bold text-green-400 mt-2">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
              SEDANG BERLANGSUNG
            </span>
          )}
          {eventStatus === 'completed' && (
            <span className="inline-flex items-center gap-1 text-xs md:text-sm font-bold text-slate-500 mt-2">SELESAI</span>
          )}
          {eventStatus === 'draft' && (
            <span className="inline-flex items-center gap-1 text-xs md:text-sm font-bold text-yellow-500 mt-2">DRAFT</span>
          )}

          {isLiveMode && (
            <span className="block text-[10px] md:text-xs text-blue-500 mt-1 font-mono">
              📡 Mode LIVE — otomatis mengikuti event aktif
            </span>
          )}

          {lastUpdate && (
            <p className="text-[10px] md:text-sm text-slate-500 mt-1">Update terakhir: {lastUpdate.toLocaleTimeString('id-ID')}</p>
          )}
          {error && (
            <p className="text-xs md:text-sm text-red-400 mt-1 animate-pulse">⚠️ {error}</p>
          )}
        </header>
      )}

      {/* MAIN CONTENT */}
      {/* ✅ FIX FOOTER: flex-1 + min-h-0 (KRITIS agar flex child bisa scroll) */}
      <main className="flex-1 min-h-0 relative w-full overflow-hidden">

        {/* MOBILE VIEW */}
        <div className="block md:hidden h-full overflow-y-auto p-4 space-y-6 pb-24">
          {areas.length === 0 ? (
            <div className="text-center text-slate-400 text-lg mt-10">Belum ada Area yang diaktifkan.</div>
          ) : (
            areas.map((area) => {
              const grid = generateGrid(area.columns)
              return (
                <div key={area.id} className="bg-slate-900 rounded-xl p-4 shadow-xl border border-slate-800">
                  <h1 className="text-xl font-bold text-center mb-4 text-blue-400 border-b border-slate-800 pb-2">{area.nama}</h1>
                  <div className="bg-slate-200 text-slate-900 rounded-lg px-4 py-2 mb-4 mx-auto w-fit shadow-lg flex items-center gap-2">
                    <div className="text-xl">✝️</div><div className="font-bold">ALTAR</div>
                  </div>
                  {grid && (
                    <div className="overflow-x-auto pb-2">
                      <table className="border-collapse w-fit mx-auto">
                        <thead>
                          <tr>
                            <th className="border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-bold text-slate-400"></th>
                            {grid.kolomList.map(k => (<th key={k} className="border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-bold min-w-[40px] text-slate-300">{k}</th>))}
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from({ length: grid.maxBaris }, (_, i) => i + 1).map(b => (
                            <tr key={b}>
                              <td className="border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-bold text-center text-slate-400">{b}</td>
                              {grid.kolomList.map(k => {
                                const col = area.columns.find(c => c.baris === b && c.kolom === k)
                                return (
                                  <td key={`${b}-${k}`} className="border border-slate-700 p-1">
                                    {col ? (
                                      <div className={`rounded p-2 flex flex-col items-center justify-center shadow-sm ${getStatusColor(col.status)}`}>
                                        <span className="text-[10px] font-bold opacity-80 leading-none mb-1">{col.nama_display}</span>
                                        <span className="text-[10px] font-bold leading-none">{getStatusText(col)}</span>
                                      </div>
                                    ) : (
                                      <div className="bg-slate-950/50 rounded p-2 flex items-center justify-center min-h-[30px]"><span className="text-slate-700 text-xs">-</span></div>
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

        {/* DESKTOP / TV VIEW (FULL SCREEN CAROUSEL) */}
        <div className="hidden md:flex h-full w-full relative">
          <div
            className="flex transition-transform duration-700 ease-in-out h-full w-full"
            style={{ transform: `translateX(-${safeIndex * 100}%)` }}
          >
            {areas.map((area) => {
              const grid = generateGrid(area.columns)
              return (
                <div key={area.id} className="w-full h-full flex-shrink-0 flex items-center justify-center p-6 overflow-auto">
                  <div className="bg-slate-900 rounded-2xl p-6 md:p-10 shadow-2xl border border-slate-800 max-w-full">
                    <h3 className="text-3xl md:text-5xl font-bold text-center mb-6 text-blue-400">{area.nama}</h3>
                    <div className="bg-slate-200 text-slate-900 rounded-lg px-8 py-3 mb-8 mx-auto w-fit shadow-lg text-center">
                      <div className="text-3xl mb-1">✝️</div>
                      <div className="font-bold text-xl">ALTAR</div>
                    </div>
                    {grid && (
                      <div className="overflow-x-auto">
                        <table className="border-collapse w-fit mx-auto">
                          <thead>
                            <tr>
                              <th className="border-2 border-slate-700 bg-slate-800 px-4 py-2 text-sm font-bold text-slate-400"></th>
                              {grid.kolomList.map(k => (
                                <th key={k} className="border-2 border-slate-700 bg-slate-800 px-6 py-2 text-xl font-bold min-w-[120px] text-slate-300">{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from({ length: grid.maxBaris }, (_, i) => i + 1).map(b => (
                              <tr key={b}>
                                <td className="border-2 border-slate-700 bg-slate-800 px-4 py-3 text-xl font-bold text-center min-w-[50px] text-slate-400">{b}</td>
                                {grid.kolomList.map(k => {
                                  const col = area.columns.find(c => c.baris === b && c.kolom === k)
                                  return (
                                    <td key={`${b}-${k}`} className="border-2 border-slate-700 p-2">
                                      {col ? (
                                        <div className={`rounded-lg p-4 flex flex-col items-center justify-center shadow-md ${getStatusColor(col.status)}`}>
                                          <span className="text-xs font-medium opacity-80 mb-1">KOLOM</span>
                                          <span className="text-2xl font-black mb-1">{col.nama_display}</span>
                                          <span className="text-sm font-bold tracking-wider">{getStatusText(col)}</span>
                                        </div>
                                      ) : (
                                        <div className="bg-slate-950/50 rounded-lg p-4 flex items-center justify-center min-h-[90px]">
                                          <span className="text-slate-700 text-2xl">-</span>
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

          <div className="absolute top-4 right-4 z-10 bg-black/60 backdrop-blur px-4 py-2 rounded-lg text-sm md:text-base text-slate-200 border border-slate-700 font-mono">
            {safeIndex + 1} / {areas.length}
          </div>
        </div>
      </main>

      {/* ✅ FOOTER: flex-shrink-0 agar tidak di-compress saat zoom */}
      <footer className="bg-slate-900 border-t border-slate-800 p-3 md:p-4 z-20 flex-shrink-0">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-3 md:gap-6">
          <div className="flex flex-wrap justify-center gap-4 md:gap-6 text-xs md:text-sm font-semibold text-slate-300">
            <div className="flex items-center gap-2"><div className="w-4 h-4 md:w-5 md:h-5 rounded bg-emerald-600"></div>Tersedia</div>
            <div className="flex items-center gap-2"><div className="w-4 h-4 md:w-5 md:h-5 rounded bg-yellow-500"></div>Hampir Penuh</div>
            <div className="flex items-center gap-2"><div className="w-4 h-4 md:w-5 md:h-5 rounded bg-red-600"></div>Penuh</div>
          </div>
          <div className="flex flex-wrap justify-center items-center gap-4 md:gap-8 text-xs md:text-sm">
            <span className="flex items-center gap-2 text-emerald-400 font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Area Aktif: {areas.length} Ruang
            </span>
            {areas.length > 0 && (
              <span className="text-blue-300 font-medium flex items-center gap-2">
                ▶ Sedang tampil: {areas[safeIndex]?.nama}
              </span>
            )}
            <span className="hidden md:flex items-center gap-2 text-slate-600">
              Tekan <kbd className="bg-slate-800 px-2 py-0.5 rounded border border-slate-700 font-mono">H</kbd> hide/show header
            </span>
          </div>
        </div>
      </footer>
    </div>
  )
}