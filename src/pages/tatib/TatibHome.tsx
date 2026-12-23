import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'

interface Assignment {
  id: string
  event_id: string
  area_id: string
  event_nama: string
  event_tanggal: string
  event_status: string
  area_nama: string
}

function firstOf<T>(v: T | T[] | null | undefined): T | null {
  if (Array.isArray(v)) return v[0] ?? null
  return v ?? null
}

export default function TatibHome() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [loading, setLoading] = useState(true)

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('') // ✅ STATE BARU: pencarian

  useEffect(() => {
    if (!profile) return
    fetchAssignments()
  }, [profile])

  async function fetchAssignments() {
    const userId = profile?.id
    if (!userId) return

    const { data, error } = await supabase
      .from('tatib_assignments')
      .select(`
        id, event_id, area_id,
        misa_events (nama, tanggal, status),
        seating_areas (nama)
      `)
      .eq('user_id', userId)
      .order('event_id', { ascending: true })

    if (error) {
      console.error(error)
    } else {
      const formatted = (data || []).map(item => {
        const ev = firstOf(item.misa_events as any)
        const ar = firstOf(item.seating_areas as any)
        return {
          id: item.id,
          event_id: item.event_id,
          area_id: item.area_id,
          event_nama: ev?.nama ?? 'Event Tidak Diketahui',
          event_tanggal: ev?.tanggal ?? '-',
          event_status: ev?.status ?? 'draft',
          area_nama: ar?.nama ?? 'Area Tidak Diketahui'
        }
      })
      setAssignments(formatted)
    }
    setLoading(false)
  }

  useEffect(() => {
    if (assignments.length === 0) return
    const activeEvent = assignments.find(a => a.event_status === 'active')
    setSelectedEventId(prev => prev ?? (activeEvent?.event_id ?? assignments[0].event_id))
  }, [assignments])

  // Kelompokkan assignment per event
  const grouped = assignments.reduce<Record<string, Assignment[]>>((acc, t) => {
    ;(acc[t.event_id] ||= []).push(t)
    return acc
  }, {})

  const eventList = Object.entries(grouped).map(([eventId, tasks]) => ({
    eventId,
    tasks,
    nama: tasks[0].event_nama,
    tanggal: tasks[0].event_tanggal,
    status: tasks[0].event_status
  }))

  const selected = eventList.find(e => e.eventId === selectedEventId) ?? eventList[0]

  // ✅ SORT ABJAD + FILTER SEARCH (memoized)
  const filteredTasks = useMemo(() => {
    if (!selected) return []
    const query = searchQuery.trim().toLowerCase()

    // 1. Sort abjad (case-insensitive, locale-aware)
    const sorted = [...selected.tasks].sort((a, b) =>
      a.area_nama.localeCompare(b.area_nama, 'id', { sensitivity: 'base' })
    )

    // 2. Filter berdasarkan query
    if (!query) return sorted
    return sorted.filter(t => t.area_nama.toLowerCase().includes(query))
  }, [selected, searchQuery])

  async function handleLogout() {
    await signOut()
    navigate('/login')
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-gray-100">Memuat tugas...</div>

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="bg-blue-700 text-white p-4 shadow-md flex justify-between items-center">
        <div>
          <h1 className="text-lg font-bold">Portal Petugas Tatib</h1>
          <p className="text-xs text-blue-200">Halo, {profile?.nama_lengkap}</p>
        </div>
        <button onClick={handleLogout} className="text-xs bg-red-600 px-3 py-1.5 rounded hover:bg-red-700">Logout</button>
      </div>

      <div className="p-4 max-w-3xl mx-auto">
        <h2 className="text-xl font-bold text-gray-800 mb-4">Daftar Tugas Anda</h2>

        {assignments.length === 0 ? (
          <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">
            <p>Belum ada penugasan untuk akun Anda.</p>
            <p className="text-sm mt-2">Silakan hubungi Administrator Paroki.</p>
          </div>
        ) : (
          <>
            {/* PEMILIH EVENT */}
            {eventList.length > 1 && (
              <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200 mb-5">
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                  📅 Pilih Event Misa
                </label>
                <select
                  value={selected?.eventId ?? ''}
                  onChange={e => {
                    setSelectedEventId(e.target.value)
                    setSearchQuery('') // ✅ Reset search saat ganti event
                  }}
                  className="w-full border border-gray-300 rounded-lg px-4 py-3 text-base font-semibold text-gray-800 bg-gray-50 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  {eventList.map(ev => (
                    <option key={ev.eventId} value={ev.eventId}>
                      {ev.nama} — {ev.tanggal} {ev.status === 'active' ? '(Aktif)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* JUDUL EVENT */}
            {selected && (
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-xs text-gray-500 font-medium uppercase tracking-wide">Event Saat Ini</p>
                  <h3 className="text-lg md:text-xl font-bold text-gray-700">{selected.nama}</h3>
                  <p className="text-sm text-gray-500">🗓️ {selected.tanggal}</p>
                </div>
                {selected.status === 'active' && (
                  <span className="text-xs font-bold text-green-700 bg-green-100 border border-green-300 px-3 py-1.5 rounded-full animate-pulse">
                    ● SEDANG BERLANGSUNG
                  </span>
                )}
              </div>
            )}

            {/* ✅ SEARCH BOX: sticky, auto-filter, counter */}
            <div className="sticky top-0 z-10 bg-gray-100 pb-3">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-lg">🔍</span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Cari area... (ketik huruf, misal: T → Teras, Tenda)"
                  className="w-full border border-gray-300 rounded-lg pl-10 pr-10 py-3 text-base bg-white shadow-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  autoComplete="off"
                  spellCheck={false}
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-xl leading-none"
                    aria-label="Hapus pencarian"
                  >
                    ✕
                  </button>
                )}
              </div>
              {/* Counter hasil */}
              {searchQuery && (
                <p className="text-xs text-gray-500 mt-2 ml-1">
                  Menampilkan <span className="font-bold text-blue-600">{filteredTasks.length}</span> dari{' '}
                  <span className="font-bold">{selected?.tasks.length ?? 0}</span> area
                  {filteredTasks.length === 0 && ' — tidak ditemukan'}
                </p>
              )}
            </div>

            {/* DAFTAR AREA */}
            <div className="space-y-4">
              {filteredTasks.length === 0 ? (
                <div className="bg-white p-8 rounded-xl shadow text-center">
                  <div className="text-5xl mb-3">🔍</div>
                  <p className="text-gray-700 font-semibold">Area tidak ditemukan</p>
                  <p className="text-sm text-gray-500 mt-1">
                    Coba kata kunci lain, atau{' '}
                    <button onClick={() => setSearchQuery('')} className="text-blue-600 underline">
                      hapus pencarian
                    </button>
                  </p>
                </div>
              ) : (
                filteredTasks.map((task) => (
                  <div
                    key={task.id}
                    onClick={() => navigate(`/tatib/${task.event_id}/${task.area_id}`)}
                    className="bg-white p-5 md:p-6 rounded-xl shadow-sm border border-gray-200 hover:border-blue-500 hover:shadow-md cursor-pointer transition flex justify-between items-center group"
                  >
                    <div className="min-w-0">
                      <h3 className="text-2xl md:text-3xl font-black text-gray-900 group-hover:text-blue-700 leading-tight break-words">
                        {task.area_nama}
                      </h3>
                      <p className="text-sm text-gray-500 mt-1">
                        Tap untuk kelola kursi area ini →
                      </p>
                    </div>
                    <div className="text-blue-600 text-3xl group-hover:translate-x-1 transition shrink-0">→</div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}