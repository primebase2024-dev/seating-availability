import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'

interface Area {
  id: string
  nama: string
  is_active: boolean
  assigned_tatib_ids: string[]
}

interface TatibUser {
  id: string
  nama_lengkap: string
  email: string
}

interface SourceEvent {
  id: string
  nama: string
  tanggal: string
}

export default function EventSetup() {
  const { eventId } = useParams<{ eventId: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [eventName, setEventName] = useState('')
  const [areas, setAreas] = useState<Area[]>([])
  const [tatibUsers, setTatibUsers] = useState<TatibUser[]>([])
  const [loading, setLoading] = useState(true)

  // ✅ STATE BARU: Reset & Copy
  const [busy, setBusy] = useState(false)
  const [showCopyModal, setShowCopyModal] = useState(false)
  const [sourceEvents, setSourceEvents] = useState<SourceEvent[]>([])
  const [copySourceEventId, setCopySourceEventId] = useState('')
  const [copyAlsoReset, setCopyAlsoReset] = useState(true)

  // Helper: user id untuk kolom updated_by (aman terhadap beda struktur profile)
  const getUserId = () => (profile as any)?.id ?? (profile as any)?.user_id ?? null

  useEffect(() => {
    if (!eventId || !profile?.tenant_id) return
    fetchData()
    fetchTatibUsers()
  }, [eventId, profile])

  async function fetchTatibUsers() {
    const { data } = await supabase
      .from('profiles')
      .select('id, nama_lengkap, email')
      .eq('tenant_id', profile?.tenant_id)
      .eq('role', 'tatib')
      .order('nama_lengkap')
    if (data) setTatibUsers(data)
  }

  async function fetchData() {
    setLoading(true)
    const { data: eventData } = await supabase
      .from('misa_events').select('nama').eq('id', eventId).single()
    if (eventData) setEventName(eventData.nama)

    const { data: areasData } = await supabase
      .from('seating_areas')
      .select('id, nama, urutan')
      .eq('tenant_id', profile?.tenant_id)
      .order('urutan', { ascending: true })

    const { data: configData } = await supabase
      .from('event_area_config')
      .select('area_id, is_active')
      .eq('event_id', eventId)

    const { data: assignmentData } = await supabase
      .from('tatib_assignments')
      .select('area_id, user_id')
      .eq('event_id', eventId)

    const activeAreaIds = new Set(configData?.filter(c => c.is_active).map(c => c.area_id) || [])
    const assignmentsByArea: Record<string, string[]> = {}
    assignmentData?.forEach(a => {
      if (!assignmentsByArea[a.area_id]) assignmentsByArea[a.area_id] = []
      assignmentsByArea[a.area_id].push(a.user_id)
    })

    const formattedAreas = areasData?.map(area => ({
      id: area.id,
      nama: area.nama,
      is_active: activeAreaIds.has(area.id),
      assigned_tatib_ids: assignmentsByArea[area.id] || []
    })) || []

    setAreas(formattedAreas)
    setLoading(false)
  }

  async function toggleAreaActive(areaId: string, isActive: boolean) {
    const { error } = await supabase
      .from('event_area_config')
      .upsert({ event_id: eventId, area_id: areaId, is_active: isActive }, { onConflict: 'event_id,area_id' })
    if (error) alert('Gagal update status area: ' + error.message)
    else setAreas(prev => prev.map(a => a.id === areaId ? { ...a, is_active: isActive } : a))
  }

  async function saveTatibAssignment(areaId: string, tatibIds: string[]) {
    await supabase.from('tatib_assignments').delete().eq('event_id', eventId).eq('area_id', areaId)
    if (tatibIds.length > 0) {
      const payload = tatibIds.map(userId => ({ event_id: eventId, area_id: areaId, user_id: userId }))
      const { error } = await supabase.from('tatib_assignments').insert(payload)
      if (error) { alert('Gagal menyimpan tatib: ' + error.message); return }
    }
    setAreas(prev => prev.map(a => a.id === areaId ? { ...a, assigned_tatib_ids: tatibIds } : a))
    alert('Penugasan Tatib berhasil disimpan!')
  }

  // ============================================================
  // ✅ FITUR RESET STATUS (UPDATE, bukan DELETE)
  // ============================================================
  async function resetColumnsForArea(areaId: string): Promise<number> {
    const { data: cols, error: e1 } = await supabase
      .from('seating_columns')
      .select('id, kapasitas')
      .eq('area_id', areaId)
      .eq('is_available', true)
    if (e1) throw e1
    if (!cols || cols.length === 0) return 0

    const userId = getUserId()
    const now = new Date().toISOString()
    const rows = cols.map(c => ({
      column_id: c.id,
      misa_event_id: eventId,
      jumlah_tersedia: c.kapasitas ?? 0,   // kembali ke kapasitas awal
      is_green: true,
      status: 'available',
      updated_by: userId,
      updated_at: now
    }))

    // Upsert batch = 1 query. Tidak menghapus baris lama, hanya menimpa nilainya.
    const { error } = await supabase
      .from('seating_status')
      .upsert(rows, { onConflict: 'column_id,misa_event_id' })
    if (error) throw error
    return rows.length
  }

  async function handleResetArea(areaId: string, namaArea: string) {
    if (!confirm(`Reset SEMUA kolom di "${namaArea}" menjadi GREEN (Tersedia)?\nData tidak dihapus, hanya status & jumlah tersedia di-set ulang ke kapasitas.`)) return
    setBusy(true)
    try {
      const n = await resetColumnsForArea(areaId)
      alert(n > 0 ? `✅ ${n} kolom di "${namaArea}" sudah GREEN.` : `Area "${namaArea}" tidak punya kolom tersedia.`)
    } catch (err: any) {
      alert('❌ Gagal reset: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleResetAll() {
    const active = areas.filter(a => a.is_active)
    if (active.length === 0) return alert('Belum ada area aktif untuk di-reset.')
    if (!confirm(`Reset SEMUA kolom di ${active.length} area aktif menjadi GREEN?\nData tidak dihapus.`)) return
    setBusy(true)
    try {
      let total = 0
      // ⚠️ LOOP SEQUENTIAL (bukan Promise.all) agar tidak membanjiri connection pool Supabase (pool=15)
      for (const a of active) {
        total += await resetColumnsForArea(a.id)
      }
      alert(`✅ ${total} kolom di ${active.length} area sudah GREEN.`)
    } catch (err: any) {
      alert('❌ Gagal reset: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  // ============================================================
  // ✅ FITUR COPY / AKTIFKAN SEMUA AREA
  // ============================================================
  async function handleEnableAllAreas() {
    if (!confirm(`Aktifkan SEMUA area paroki (${areas.length}) untuk event ini?`)) return
    setBusy(true)
    try {
      const rows = areas.map(a => ({ event_id: eventId, area_id: a.id, is_active: true }))
      const { error } = await supabase.from('event_area_config').upsert(rows, { onConflict: 'event_id,area_id' })
      if (error) throw error
      alert(`✅ ${rows.length} area diaktifkan.`)
      fetchData()
    } catch (err: any) {
      alert('❌ Gagal: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  async function openCopyModal() {
    const { data } = await supabase
      .from('misa_events')
      .select('id, nama, tanggal')
      .eq('tenant_id', profile?.tenant_id)
      .neq('id', eventId)
      .order('tanggal', { ascending: false })
    setSourceEvents(data || [])
    setCopySourceEventId('')
    setCopyAlsoReset(true)
    setShowCopyModal(true)
  }

  async function handleCopyAreas() {
    if (!copySourceEventId) return alert('Pilih event sumber terlebih dahulu.')
    setBusy(true)
    try {
      const { data: srcConfig, error } = await supabase
        .from('event_area_config')
        .select('area_id')
        .eq('event_id', copySourceEventId)
        .eq('is_active', true)
      if (error) throw error
      if (!srcConfig || srcConfig.length === 0) {
        alert('Event sumber tidak punya area aktif.')
        setBusy(false)
        return
      }
      const rows = srcConfig.map(c => ({ event_id: eventId, area_id: c.area_id, is_active: true }))
      const { error: e2 } = await supabase.from('event_area_config').upsert(rows, { onConflict: 'event_id,area_id' })
      if (e2) throw e2

      let resetInfo = ''
      if (copyAlsoReset) {
        let total = 0
        for (const r of rows) {
          try { total += await resetColumnsForArea(r.area_id) } catch { /* lanjutkan area lain */ }
        }
        resetInfo = ` & ${total} kolom di-reset GREEN.`
      }
      alert(`✅ ${rows.length} area di-copy dari event sumber${resetInfo}`)
      setShowCopyModal(false)
      fetchData()
    } catch (err: any) {
      alert('❌ Gagal copy: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <div className="p-8 text-center">Memuat Konfigurasi Event...</div>

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-5xl mx-auto">
        <div className="mb-6">
          <button onClick={() => navigate('/admin/events')} className="text-sm text-blue-600 hover:underline mb-1">← Kembali</button>
          <h1 className="text-2xl font-bold text-gray-800">Konfigurasi Event: {eventName}</h1>
          <p className="text-sm text-gray-500">Pilih area yang aktif, tugaskan petugas Tatib, dan atur status ketersediaan.</p>
        </div>

        {/* ✅ TOOLBAR AKSI CEPAT */}
        <div className="bg-white rounded-xl shadow p-4 mb-6 flex flex-wrap gap-3 items-center">
          <span className="text-sm font-semibold text-gray-600">Aksi Cepat:</span>
          <button onClick={handleEnableAllAreas} disabled={busy}
            className="px-4 py-2 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 disabled:opacity-50">
            ⚡ Aktifkan Semua Area
          </button>
          <button onClick={openCopyModal} disabled={busy}
            className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50">
            📋 Copy Area dari Event Lain
          </button>
          <button onClick={handleResetAll} disabled={busy}
            className="px-4 py-2 bg-amber-500 text-white text-sm rounded-lg hover:bg-amber-600 disabled:opacity-50">
            🔄 Reset Semua Status → Green
          </button>
          {busy && <span className="text-xs text-gray-500 animate-pulse">Memproses…</span>}
        </div>

        {/* MODAL COPY */}
        {showCopyModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
              <h2 className="text-xl font-bold mb-2">📋 Copy Konfigurasi Area</h2>
              <p className="text-sm text-gray-500 mb-4">
                Area yang aktif di event sumber akan diaktifkan juga di event ini.
              </p>
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Event Sumber</label>
                <select value={copySourceEventId} onChange={e => setCopySourceEventId(e.target.value)}
                  className="mt-1 block w-full border border-gray-300 rounded-md p-2">
                  <option value="">— Pilih event —</option>
                  {sourceEvents.map(ev => (
                    <option key={ev.id} value={ev.id}>{ev.nama} ({ev.tanggal})</option>
                  ))}
                </select>
                {sourceEvents.length === 0 && (
                  <p className="text-xs text-red-500 mt-2">Belum ada event lain di paroki ini.</p>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700 mb-4 cursor-pointer">
                <input type="checkbox" checked={copyAlsoReset} onChange={e => setCopyAlsoReset(e.target.checked)}
                  className="h-4 w-4 text-green-600 rounded border-gray-300" />
                Sekalian reset status area hasil copy jadi GREEN
              </label>
              <div className="flex justify-end space-x-2">
                <button type="button" onClick={() => setShowCopyModal(false)} className="px-4 py-2 bg-gray-200 rounded-lg">Batal</button>
                <button onClick={handleCopyAreas} disabled={busy || !copySourceEventId}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50">
                  {busy ? 'Memproses…' : 'Konfirmasi Copy'}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {areas.length === 0 ? (
            <div className="bg-white rounded-xl p-8 text-center text-gray-500 shadow">
              Belum ada Area di Denah Gereja. Silakan setup di menu "Denah Gereja" terlebih dahulu.
            </div>
          ) : (
            areas.map(area => (
              <div key={area.id} className={`bg-white rounded-xl shadow overflow-hidden border-l-4 transition-all ${area.is_active ? 'border-green-500' : 'border-gray-300 opacity-75'}`}>
                <div className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="text-lg font-bold text-gray-800">{area.nama}</h3>
                      <p className="text-xs text-gray-500">Area fisik di gereja</p>
                    </div>
                    <label className="flex items-center cursor-pointer">
                      <div className="relative">
                        <input type="checkbox" className="sr-only" checked={area.is_active}
                          onChange={(e) => toggleAreaActive(area.id, e.target.checked)} />
                        <div className={`block w-14 h-8 rounded-full transition ${area.is_active ? 'bg-green-500' : 'bg-gray-300'}`}></div>
                        <div className={`dot absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition transform ${area.is_active ? 'translate-x-6' : ''}`}></div>
                      </div>
                      <span className="ml-3 text-sm font-medium text-gray-700">
                        {area.is_active ? 'Aktif untuk Event Ini' : 'Tidak Aktif'}
                      </span>
                    </label>
                  </div>

                  {/* ✅ TOMBOL RESET PER AREA (hanya jika aktif) */}
                  {area.is_active && (
                    <div className="mb-4">
                      <button onClick={() => handleResetArea(area.id, area.nama)} disabled={busy}
                        className="text-sm px-3 py-1.5 bg-amber-100 text-amber-700 rounded-lg hover:bg-amber-200 font-medium disabled:opacity-50">
                        🔄 Reset Status Area Ini → Green
                      </button>
                    </div>
                  )}

                  {area.is_active && (
                    <div className="mt-2 pt-4 border-t border-gray-100">
                      <h4 className="font-medium text-gray-700 mb-3 flex items-center gap-2">👮 Penugasan Petugas Tatib</h4>
                      {tatibUsers.length === 0 ? (
                        <p className="text-sm text-red-500 italic">Belum ada user dengan role 'tatib' di paroki ini. Silakan undang di menu Kelola User.</p>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 max-h-48 overflow-y-auto p-2 bg-gray-50 rounded-lg mb-4">
                            {tatibUsers.map(user => {
                              const isSelected = area.assigned_tatib_ids.includes(user.id)
                              return (
                                <label key={user.id}
                                  className={`flex items-center space-x-2 p-2 rounded cursor-pointer transition ${isSelected ? 'bg-blue-100 border border-blue-300' : 'bg-white border border-gray-200 hover:bg-gray-100'}`}>
                                  <input type="checkbox" checked={isSelected}
                                    onChange={(e) => {
                                      const newIds = e.target.checked
                                        ? [...area.assigned_tatib_ids, user.id]
                                        : area.assigned_tatib_ids.filter(id => id !== user.id)
                                      setAreas(prev => prev.map(a => a.id === area.id ? { ...a, assigned_tatib_ids: newIds } : a))
                                    }}
                                    className="h-4 w-4 text-blue-600 rounded border-gray-300" />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-gray-900 truncate">{user.nama_lengkap}</p>
                                    <p className="text-xs text-gray-500 truncate">{user.email}</p>
                                  </div>
                                </label>
                              )
                            })}
                          </div>
                          <div className="flex justify-end">
                            <button onClick={() => saveTatibAssignment(area.id, area.assigned_tatib_ids)}
                              className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition">
                              💾 Simpan Penugasan Area Ini
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}