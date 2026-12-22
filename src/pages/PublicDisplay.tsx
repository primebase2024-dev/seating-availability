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
  columns: ColumnData[]
}

export default function PublicDisplay() {
  const { eventId } = useParams<{ eventId: string }>()
  
  const [eventName, setEventName] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [areas, setAreas] = useState<AreaData[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)
  
  // ✅ STATE UNTUK TOGGLE HEADER (Tombol 'h')
  const [showHeader, setShowHeader] = useState(true)

  useEffect(() => {
    if (!eventId) return
    fetchData()
    
    // ✅ POLLING 5 DETIK (Tidak akan mengganggu animasi karena key stabil)
    const interval = setInterval(() => {
      fetchData()
    }, 5000)

    return () => clearInterval(interval)
  }, [eventId])

  // ✅ LISTENER TOMBOL 'h' UNTUK HIDE/SHOW HEADER
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setShowHeader(prev => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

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

      const { data: activeConfig, error: configError } = await supabase
        .from('event_area_config')
        .select('area_id, seating_areas (id, nama)')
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
          const areaId = col.area_id
          const status = col.seating_status?.[0] || { status: 'available', jumlah_tersedia: -1 }

          if (!grouped[areaId]) {
            grouped[areaId] = { id: areaId, nama: areaName, columns: [] }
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

        setAreas(Object.values(grouped))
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

  if (loading && areas.length === 0) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <h1 className="text-2xl md:text-4xl font-bold text-slate-300 animate-pulse">Memuat Data Kursi...</h1>
      </div>
    )
  }

  return (
    // ✅ NIGHTMODE/DARKMODE FRIENDLY: Menggunakan slate-950 sebagai base (lebih gelap & nyaman di mata)
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      
      {/* ✅ HEADER (Bisa di-hide dengan tombol 'h') */}
      {showHeader && (
        <header className="bg-slate-900 p-4 md:p-6 text-center shadow-lg z-20 border-b border-slate-800 transition-all duration-300">
          <h1 className="text-xl md:text-4xl font-bold tracking-wide mb-1 md:mb-2 text-blue-400">KETERSEDIAAN TEMPAT DUDUK</h1>
          <h2 className="text-lg md:text-2xl font-semibold text-slate-200">{eventName || 'Event Tidak Ditemukan'}</h2>
          <p className="text-sm md:text-xl text-slate-400 mt-1">{eventDate} | Pukul {eventTime}</p>
          
          {lastUpdate && (
            <p className="text-xs md:text-sm text-slate-500 mt-2">
              Update terakhir: {lastUpdate.toLocaleTimeString('id-ID')}
            </p>
          )}
          
          {error && (
            <p className="text-xs md:text-sm text-red-400 mt-2 animate-pulse">
              ⚠️ {error}
            </p>
          )}
        </header>
      )}

      {/* ========================================== */}
      {/* MOBILE VIEW (Scrollable, No Animation)     */}
      {/* ========================================== */}
      <div className="block md:hidden flex-1 overflow-y-auto p-4 space-y-6 pb-20">
        {areas.length === 0 ? (
          <div className="text-center text-slate-400 text-lg mt-10">Belum ada Area yang diaktifkan.</div>
        ) : (
          areas.map((area) => {
            const grid = generateGrid(area.columns)
            return (
              <div key={area.id} className="bg-slate-900 rounded-xl p-4 shadow-xl border border-slate-800">
                <h1 className="text-xl font-bold text-center mb-4 text-blue-400 border-b border-slate-800 pb-2">{area.nama}</h1>
                
                <div className="bg-slate-200 text-slate-900 rounded-lg px-4 py-2 mb-4 mx-auto w-fit shadow-lg flex items-center gap-2">
                  <div className="text-xl">✝️</div>
                  <div className="font-bold">ALTAR</div>
                </div>

                {grid && (
                  <div className="overflow-x-auto pb-2">
                    <table className="border-collapse w-fit mx-auto">
                      <thead>
                        <tr>
                          <th className="border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-bold text-slate-400"></th>
                          {grid.kolomList.map(kolom => (
                            <th key={kolom} className="border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-bold min-w-[40px] text-slate-300">{kolom}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: grid.maxBaris }, (_, i) => i + 1).map(baris => (
                          <tr key={baris}>
                            <td className="border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-bold text-center text-slate-400">{baris}</td>
                            {grid.kolomList.map(kolom => {
                              const col = area.columns.find(c => c.baris === baris && c.kolom === kolom)
                              return (
                                <td key={`${baris}-${kolom}`} className="border border-slate-700 p-1">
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
      {/* TV / DESKTOP VIEW - SEAMLESS MARQUEE       */}
      {/* ========================================== */}
      <div className="hidden md:flex flex-1 items-center relative overflow-hidden py-10">

        {areas.length === 0 ? (
          <div className="w-full text-center text-slate-400 text-2xl">
            Belum ada Area yang diaktifkan untuk Event ini.
          </div>
        ) : (
          <div className="scroll-container w-full overflow-hidden">

            <div
              className="scroll-content flex w-max animate-marquee"
              style={{
                animationDuration: `${Math.max(40, areas.length * 5)}s`
              }}
            >

              {/* GROUP PERTAMA */}
              <div className="flex items-stretch gap-8 pr-8">
                {areas.map((area) => {
                  const grid = generateGrid(area.columns)

                  return (
                    <div
                      key={`first-${area.id}`}
                      className="bg-slate-900 rounded-2xl p-6 w-[600px] flex-shrink-0 shadow-xl border border-slate-800"
                    >
                      <h3 className="text-3xl font-bold text-center mb-6 text-blue-400">
                        {area.nama}
                      </h3>

                      <div className="bg-slate-200 text-slate-900 rounded-lg px-8 py-3 mb-6 mx-auto w-fit shadow-lg">
                        <div className="text-center">
                          <div className="text-2xl mb-1">✝️</div>
                          <div className="font-bold text-lg">ALTAR</div>
                        </div>
                      </div>

                      {grid && (
                        <div className="overflow-x-auto">
                          <table className="border-collapse w-fit mx-auto">
                            <thead>
                              <tr>
                                <th className="border-2 border-slate-700 bg-slate-800 px-4 py-2 text-sm font-bold text-slate-400"></th>

                                {grid.kolomList.map(kolom => (
                                  <th
                                    key={kolom}
                                    className="border-2 border-slate-700 bg-slate-800 px-6 py-2 text-lg font-bold min-w-[120px] text-slate-300"
                                  >
                                    {kolom}
                                  </th>
                                ))}
                              </tr>
                            </thead>

                            <tbody>
                              {Array.from(
                                { length: grid.maxBaris },
                                (_, i) => i + 1
                              ).map(baris => (
                                <tr key={baris}>
                                  <td className="border-2 border-slate-700 bg-slate-800 px-4 py-3 text-lg font-bold text-center min-w-[50px] text-slate-400">
                                    {baris}
                                  </td>

                                  {grid.kolomList.map(kolom => {
                                    const col = area.columns.find(
                                      c => c.baris === baris && c.kolom === kolom
                                    )

                                    return (
                                      <td
                                        key={`${baris}-${kolom}`}
                                        className="border-2 border-slate-700 p-2"
                                      >
                                        {col ? (
                                          <div className={`rounded-lg p-4 flex flex-col items-center justify-center shadow-md transition-all ${getStatusColor(col.status)}`}>
                                            <span className="text-xs font-medium opacity-80 mb-1">
                                              KOLOM
                                            </span>

                                            <span className="text-2xl font-black mb-1">
                                              {col.nama_display}
                                            </span>

                                            <span className="text-sm font-bold tracking-wider">
                                              {getStatusText(col)}
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="bg-slate-950/50 rounded-lg p-4 flex items-center justify-center min-h-[100px]">
                                            <span className="text-slate-700 text-2xl">
                                              -
                                            </span>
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
                })}
              </div>

              {/* GROUP KEDUA - DUPLIKASI UNTUK LOOP */}
              <div className="flex items-stretch gap-8 pr-8" aria-hidden="true">
                {areas.map((area) => {
                  const grid = generateGrid(area.columns)

                  return (
                    <div
                      key={`second-${area.id}`}
                      className="bg-slate-900 rounded-2xl p-6 w-[600px] flex-shrink-0 shadow-xl border border-slate-800"
                    >
                      <h3 className="text-3xl font-bold text-center mb-6 text-blue-400">
                        {area.nama}
                      </h3>

                      <div className="bg-slate-200 text-slate-900 rounded-lg px-8 py-3 mb-6 mx-auto w-fit shadow-lg">
                        <div className="text-center">
                          <div className="text-2xl mb-1">✝️</div>
                          <div className="font-bold text-lg">ALTAR</div>
                        </div>
                      </div>

                      {grid && (
                        <div className="overflow-x-auto">
                          <table className="border-collapse w-fit mx-auto">
                            <thead>
                              <tr>
                                <th className="border-2 border-slate-700 bg-slate-800 px-4 py-2 text-sm font-bold text-slate-400"></th>

                                {grid.kolomList.map(kolom => (
                                  <th
                                    key={kolom}
                                    className="border-2 border-slate-700 bg-slate-800 px-6 py-2 text-lg font-bold min-w-[120px] text-slate-300"
                                  >
                                    {kolom}
                                  </th>
                                ))}
                              </tr>
                            </thead>

                            <tbody>
                              {Array.from(
                                { length: grid.maxBaris },
                                (_, i) => i + 1
                              ).map(baris => (
                                <tr key={baris}>
                                  <td className="border-2 border-slate-700 bg-slate-800 px-4 py-3 text-lg font-bold text-center min-w-[50px] text-slate-400">
                                    {baris}
                                  </td>

                                  {grid.kolomList.map(kolom => {
                                    const col = area.columns.find(
                                      c => c.baris === baris && c.kolom === kolom
                                    )

                                    return (
                                      <td
                                        key={`${baris}-${kolom}`}
                                        className="border-2 border-slate-700 p-2"
                                      >
                                        {col ? (
                                          <div className={`rounded-lg p-4 flex flex-col items-center justify-center shadow-md transition-all ${getStatusColor(col.status)}`}>
                                            <span className="text-xs font-medium opacity-80 mb-1">
                                              KOLOM
                                            </span>

                                            <span className="text-2xl font-black mb-1">
                                              {col.nama_display}
                                            </span>

                                            <span className="text-sm font-bold tracking-wider">
                                              {getStatusText(col)}
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="bg-slate-950/50 rounded-lg p-4 flex items-center justify-center min-h-[100px]">
                                            <span className="text-slate-700 text-2xl">
                                              -
                                            </span>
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
                })}
              </div>

            </div>
          </div>
        )}
      </div>


      {/* FOOTER LEGEND (Responsive & Darkmode Friendly) */}
      <footer className="bg-slate-900 p-3 md:p-4 flex justify-center gap-4 md:gap-8 text-sm md:text-xl font-semibold z-20 border-t border-slate-800 flex-wrap text-slate-300">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 md:w-8 md:h-8 rounded bg-emerald-600 shadow-sm"></div>
          Tersedia
        </div>
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 md:w-8 md:h-8 rounded bg-yellow-500 shadow-sm"></div>
          Hampir Penuh
        </div>
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 md:w-8 md:h-8 rounded bg-red-600 shadow-sm"></div>
          Penuh
        </div>
        {/* ✅ HINT: Menampilkan petunjuk tombol 'h' secara halus */}
        <div className="hidden md:flex items-center gap-2 text-slate-600 text-xs md:text-sm ml-4 border-l border-slate-700 pl-4">
          Tekan <kbd className="bg-slate-800 px-2 py-1 rounded border border-slate-700 font-mono">H</kbd> untuk hide/show header
        </div>
      </footer>

      <style>{`
        /* ✅ DIPERBAIKI: Animasi marquee menggunakan -25% karena konten diduplikasi 4x */
        @keyframes marquee { 
          0% { transform: translateX(0); } 
          100% { transform: translateX(-25%); } 
        }
        .animate-marquee { 
          animation: marquee 25s linear infinite; 
        }
        .scroll-content:hover { 
          animation-play-state: paused; 
        }
      `}</style>
    </div>
  )
}