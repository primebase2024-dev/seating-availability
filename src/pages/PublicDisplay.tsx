import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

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

// ⏱️ Durasi tiap ruang tampil full-screen (ms). 12 ruang → 1 siklus ~96 detik
const SLIDE_DURATION = 8000

export default function PublicDisplay() {
  const { eventId } = useParams<{ eventId: string }>()

  const [eventName, setEventName] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [areas, setAreas] = useState<AreaData[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showHeader, setShowHeader] = useState(true)

  // 🎬 State carousel
  const [current, setCurrent] = useState(0)
  const [isPaused, setIsPaused] = useState(false)

  useEffect(() => {
    if (!eventId) return
    fetchData()
    const interval = setInterval(() => fetchData(), 5000)
    return () => clearInterval(interval)
  }, [eventId])

  // ⌨️ Tombol 'h' untuk hide/show header
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') setShowHeader(prev => !prev)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // 🔁 Auto-rotate carousel (TIDAK di-reset oleh polling karena index terpisah)
  useEffect(() => {
    if (isPaused || areas.length <= 1) return
    const t = setInterval(() => {
      setCurrent(c => (c + 1) % areas.length)
    }, SLIDE_DURATION)
    return () => clearInterval(t)
  }, [areas.length, isPaused])

  async function fetchData() {
    try {
      setLoading(prev => areas.length === 0 ? true : prev)
      setError(null)

      const { data: eventData, error: eventError } = await supabase
        .from('misa_events')
        .select('nama, tanggal, waktu')
        .eq('id', eventId)
        .single()
      if (eventError) throw eventError
      if (eventData) {
        setEventName(eventData.nama)
        setEventDate(eventData.tanggal)
        setEventTime(eventData.waktu)
      }

      // ✅ Ambil 'urutan' dari seating_areas agar urutan slide stabil
      const { data: activeConfig, error: configError } = await supabase
        .from('event_area_config')
        .select('area_id, seating_areas (id, nama, urutan)')
        .eq('event_id', eventId)
        .eq('is_active', true)
      if (configError) throw configError

      if (!activeConfig || activeConfig.length === 0) {
        setAreas([])
        setLastUpdate(new Date())
        setLoading(false)
        return
      }

      const activeAreaIds = activeConfig.map(c => c.area_id)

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
          const areaConfig = activeConfig.find(c => c.area_id === col.area_id)
          const areaName = areaConfig?.seating_areas?.nama || 'Area Lain'
          const areaUrutan = areaConfig?.seating_areas?.urutan ?? 999
          const areaId = col.area_id
          const status = col.seating_status?.[0] || { status: 'available', jumlah_tersedia: -1 }

          if (!grouped[areaId]) {
            grouped[areaId] = { id: areaId, nama: areaName, urutan: areaUrutan, columns: [] }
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

        // ✅ Sort by 'urutan' → slide 1..12 sesuai denah fisik gereja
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

  // Clamp index agar aman jika jumlah area berubah saat polling
  const idx = areas.length > 0 ? Math.min(current, areas.length - 1) : 0

  if (loading && areas.length === 0) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <h1 className="text-2xl md:text-4xl font-bold text-slate-300 animate-pulse">Memuat Data Kursi...</h1>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">

      {showHeader && (
        <header className="bg-slate-900 p-3 md:p-5 text-center shadow-lg z-20 border-b border-slate-800">
          <h1 className="text-lg md:text-3xl font-bold tracking-wide mb-1 text-blue-400">KETERSEDIAAN TEMPAT DUDUK</h1>
          <h2 className="text-base md:text-2xl font-semibold text-slate-200">{eventName || 'Event Tidak Ditemukan'}</h2>
          <p className="text-xs md:text-lg text-slate-400 mt-1">{eventDate} | Pukul {eventTime}</p>
          {lastUpdate && (
            <p className="text-[10px] md:text-sm text-slate-500 mt-1">Update terakhir: {lastUpdate.toLocaleTimeString('id-ID')}</p>
          )}
          {error && (
            <p className="text-xs md:text-sm text-red-400 mt-1 animate-pulse">⚠️ {error}</p>
          )}
        </header>
      )}

      {/* ========================================== */}
      {/* MOBILE: list scroll biasa (semua 12 tampil) */}
      {/* ========================================== */}
      <div className="block md:hidden flex-1 overflow-y-auto p-4 space-y-6 pb-24">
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
                          {grid.kolomList.map(k => (
                            <th key={k} className="border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-bold min-w-[40px] text-slate-300">{k}</th>
                          ))}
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
                                    <div className="bg-slate-950/50 rounded p-2 flex items-center justify-center min-h-[30px]">
                                      <span className="text-slate-700 text-xs">-</span>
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

      {/* ========================================== */}
      {/* TV / DESKTOP: CAROUSEL FULL-SCREEN          */}
      {/* 1 ruang = 1 layar penuh, auto-rotate        */}
      {/* ========================================== */}
      <div
        className="hidden md:flex flex-1 relative overflow-hidden"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
      >
        {areas.length === 0 ? (
          <div className="w-full text-center text-slate-400 text-2xl self-center">Belum ada Area yang diaktifkan untuk Event ini.</div>
        ) : (
          <div
            className="absolute inset-0 flex transition-transform duration-700 ease-in-out"
            style={{ transform: `translateX(-${idx * 100}%)` }}
          >
            {areas.map((area) => {
              const grid = generateGrid(area.columns)
              return (
                // m-auto = center saat muat, collapse ke atas saat overflow (bisa di-scroll, tidak terpotong)
                <div key={area.id} className="w-full shrink-0 h-full flex overflow-auto p-4 md:p-8">
                  <div className="m-auto bg-slate-900 rounded-2xl p-6 md:p-8 shadow-2xl border border-slate-800 max-w-full">
                    <h3 className="text-3xl md:text-4xl font-bold text-center mb-4 text-blue-400">{area.nama}</h3>
                    <div className="bg-slate-200 text-slate-900 rounded-lg px-8 py-2 mb-6 mx-auto w-fit shadow-lg text-center">
                      <div className="text-2xl">✝️</div>
                      <div className="font-bold text-lg">ALTAR</div>
                    </div>
                    {grid && (
                      <div className="overflow-x-auto">
                        <table className="border-collapse w-fit mx-auto">
                          <thead>
                            <tr>
                              <th className="border-2 border-slate-700 bg-slate-800 px-4 py-2 text-sm font-bold text-slate-400"></th>
                              {grid.kolomList.map(k => (
                                <th key={k} className="border-2 border-slate-700 bg-slate-800 px-6 py-2 text-lg font-bold min-w-[120px] text-slate-300">{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from({ length: grid.maxBaris }, (_, i) => i + 1).map(b => (
                              <tr key={b}>
                                <td className="border-2 border-slate-700 bg-slate-800 px-4 py-3 text-lg font-bold text-center min-w-[50px] text-slate-400">{b}</td>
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
        )}

        {/* Indikator posisi slide (pojok kiri bawah area TV) */}
        {areas.length > 0 && (
          <div className="absolute bottom-4 left-4 z-10 bg-slate-900/80 backdrop-blur px-3 py-1 rounded-full text-xs md:text-sm text-slate-300 border border-slate-700">
            {idx + 1} / {areas.length}
          </div>
        )}
      </div>

      {/* FOOTER: legenda + indikator jumlah area (dipindah dari badge) + dots */}
      <footer className="bg-slate-900 p-3 md:p-4 z-20 border-t border-slate-800 flex flex-col gap-2">
        <div className="flex justify-center items-center gap-4 md:gap-8 text-sm md:text-lg font-semibold text-slate-300 flex-wrap">
          <div className="flex items-center gap-2"><div className="w-5 h-5 md:w-7 md:h-7 rounded bg-emerald-600"></div>Tersedia</div>
          <div className="flex items-center gap-2"><div className="w-5 h-5 md:w-7 md:h-7 rounded bg-yellow-500"></div>Hampir Penuh</div>
          <div className="flex items-center gap-2"><div className="w-5 h-5 md:w-7 md:h-7 rounded bg-red-600"></div>Penuh</div>
        </div>
        <div className="flex justify-center items-center gap-3 md:gap-6 text-xs md:text-sm text-slate-400 flex-wrap">
          {/* ✅ Indikator jumlah ruang (dulu badge, sekarang di footer) */}
          <span className="flex items-center gap-2 text-emerald-400 font-mono">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Area Aktif: {areas.length} Ruang
          </span>
          {/* Nama ruang yang sedang tampil */}
          {areas.length > 0 && (
            <span className="text-blue-300">▶ Sedang tampil: {areas[idx]?.nama}</span>
          )}
          {/* Dot navigasi */}
          {areas.length > 0 && (
            <div className="hidden md:flex items-center gap-1">
              {areas.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setCurrent(i)}
                  className={`h-2 rounded-full transition-all ${i === idx ? 'w-6 bg-blue-400' : 'w-2 bg-slate-700 hover:bg-slate-500'}`}
                  aria-label={`Slide ${i + 1}`}
                />
              ))}
            </div>
          )}
          <span className="hidden md:flex items-center gap-2 text-slate-600">
            Tekan <kbd className="bg-slate-800 px-2 py-0.5 rounded border border-slate-700 font-mono">H</kbd> hide/show header
          </span>
        </div>
      </footer>
    </div>
  )
}