import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Database, Download, HardDriveDownload, Loader2, AlertTriangle, Upload, Trash2, ShieldCheck, ShieldAlert } from 'lucide-react'
import { useModelStore } from '../../store/modelStore'
import { useStorageStore } from '../../store/storageStore'
import { useUIStore } from '../../store/uiStore'
import { exportBackup, importBackup, downloadBlob } from '../../services/storage/backup'
import { estimateStorage, describeUsage, requestPersistentStorage } from '../../services/storage/storageQuota'
import { clearSavedModels } from '../../services/persistence'
import { Badge, Modal, Spinner, cx } from '../ui'

/** Compact status pill shown in the header. Opens the storage panel. */
export function StorageBadge() {
  const status = useStorageStore((s) => s.status)
  const progress = useStorageStore((s) => s.progress)
  const set = useUIStore((s) => s.set)
  const label =
    status === 'saving'
      ? 'Saving…'
      : status === 'restoring'
        ? progress !== null
          ? `Restoring ${Math.round(progress * 100)}%`
          : 'Restoring…'
        : status === 'error'
          ? 'Save failed'
          : status === 'full'
            ? 'Storage full'
            : status === 'unavailable'
              ? 'No local storage'
              : status === 'saved'
                ? 'Saved locally'
                : 'Local storage'
  const tone =
    status === 'error' || status === 'full' || status === 'unavailable'
      ? '!border-amber-400/40 !bg-amber-400/10 !text-amber-200'
      : status === 'saving' || status === 'restoring'
        ? '!border-accent/40 !bg-accent/10 !text-accent'
        : '!border-mint/35 !bg-mint/10 !text-mint'
  return (
    <button
      type="button"
      onClick={() => set({ storageOpen: true })}
      title="Local model storage"
      aria-label="Open local storage"
      className={cx('chip shrink-0 gap-1 !px-2 sm:!px-2.5', tone)}
    >
      {status === 'saving' || status === 'restoring' ? <Loader2 size={10} className="animate-spin" /> : status === 'saved' ? <CheckCircle2 size={10} /> : <Database size={10} />}
      {/* Icon-only under 640px so the header stays a single row on phones. */}
      <span className="hidden text-[10px] font-semibold sm:inline">{label}</span>
      <span className="sr-only">{label}</span>
    </button>
  )
}

export function StoragePanel() {
  const open = useUIStore((s) => s.storageOpen)
  const set = useUIStore((s) => s.set)
  const toast = useUIStore((s) => s.toast)
  const models = useModelStore((s) => s.models)
  const activeId = useModelStore((s) => s.activeId)
  const storage = useStorageStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [usageText, setUsageText] = useState('')

  const refresh = useCallback(async () => {
    const usage = await estimateStorage()
    useStorageStore.getState().set({ usage })
    setUsageText(describeUsage(usage))
  }, [])

  useEffect(() => {
    if (!open) return
    void refresh()
    setConfirmClear(false)
  }, [open, refresh])

  const exportAll = async () => {
    setBusy('export-all')
    try {
      const { blob, filename, modelCount } = await exportBackup()
      downloadBlob(blob, filename)
      toast({ kind: 'success', title: 'Backup exported', description: `${modelCount} model${modelCount === 1 ? '' : 's'} with original files → ${filename}` })
    } catch (error) {
      toast({ kind: 'error', title: 'Export failed', description: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(null)
    }
  }

  const exportOne = async () => {
    if (!activeId) return
    setBusy('export-one')
    try {
      const { blob, filename } = await exportBackup(activeId)
      downloadBlob(blob, filename)
      toast({ kind: 'success', title: 'Model exported', description: filename })
    } catch (error) {
      toast({ kind: 'error', title: 'Export failed', description: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(null)
    }
  }

  const importFile = async (file: File) => {
    setBusy('import')
    try {
      const result = await importBackup(file)
      toast({
        kind: result.imported.length ? 'success' : 'warn',
        title: result.imported.length ? `${result.imported.length} model${result.imported.length === 1 ? '' : 's'} imported` : 'Nothing imported',
        description: result.rejected.length
          ? `Skipped: ${result.rejected.join(', ')}`
          : result.renamed.length
            ? `Existing models were kept — imported copies got new ids (${result.renamed.join(', ')}). Reload to see them.`
            : 'Reload the page to rebuild the imported models.',
      })
      if (result.imported.length) window.setTimeout(() => window.location.reload(), 1200)
    } catch (error) {
      toast({ kind: 'error', title: 'Import failed', description: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(null)
    }
  }

  const persist = async () => {
    const granted = await requestPersistentStorage()
    await refresh()
    toast({
      kind: granted ? 'success' : 'warn',
      title: granted ? 'Persistent storage granted' : 'Persistent storage not granted',
      description: granted
        ? 'The browser agreed not to evict your models under storage pressure.'
        : 'The browser keeps the data but may evict it when the device is low on space. Export a backup for anything important.',
    })
  }

  const clearAll = async () => {
    setBusy('clear')
    try {
      useModelStore.getState().clearAll()
      await clearSavedModels()
      await refresh()
      toast({ kind: 'info', title: 'Local library cleared', description: 'Every saved model and its files were removed from this device.' })
      setConfirmClear(false)
    } catch (error) {
      toast({ kind: 'error', title: 'Could not clear storage', description: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(null)
    }
  }

  const tone =
    storage.status === 'full' || storage.status === 'error' || storage.status === 'unavailable'
      ? 'border-amber-400/30 bg-amber-400/[0.06]'
      : 'border-white/[0.07] bg-white/[0.03]'

  return (
    <Modal open={open} onClose={() => set({ storageOpen: false })} title="Local model storage" subtitle="IndexedDB on this device — nothing leaves your phone or laptop" size="md">
      <div className="space-y-3">
        <div className={cx('rounded-xl border p-3', tone)}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
              {storage.usage?.persisted ? <ShieldCheck size={12} className="text-mint" /> : <ShieldAlert size={12} className="text-amber-300" />}
              {storage.usage?.persisted ? 'Persistent storage granted' : 'Best-effort storage'}
            </span>
            <Badge>{models.length} model{models.length === 1 ? '' : 's'}</Badge>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            {usageText || 'Measuring storage…'}
          </p>
          {storage.usage && storage.usage.quota > 0 && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className={cx('h-full rounded-full', storage.usage.ratio > 0.85 ? 'bg-amber-400' : 'bg-mint')}
                style={{ width: `${Math.max(2, Math.round(storage.usage.ratio * 100))}%` }}
              />
            </div>
          )}
          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
            Browsers can still evict site data (low disk, “clear browsing data”, iOS after long periods of no use). Export a ZIP for
            anything you cannot re-download.
          </p>
          {storage.message && <p className="mt-1.5 text-[10px] text-slate-500">Status: {storage.message}</p>}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={exportAll} disabled={!models.length || busy !== null} className="btn-ghost !justify-start !text-[11px]">
            {busy === 'export-all' ? <Spinner size={12} /> : <Download size={12} />} Export all (ZIP)
          </button>
          <button type="button" onClick={exportOne} disabled={!activeId || busy !== null} className="btn-ghost !justify-start !text-[11px]">
            {busy === 'export-one' ? <Spinner size={12} /> : <HardDriveDownload size={12} />} Export selected
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy !== null} className="btn-ghost !justify-start !text-[11px]">
            {busy === 'import' ? <Spinner size={12} /> : <Upload size={12} />} Import backup
          </button>
          <button type="button" onClick={persist} className="btn-ghost !justify-start !text-[11px]">
            <ShieldCheck size={12} /> Request persistence
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void importFile(file)
          }}
        />

        <div className="rounded-xl border border-red-400/25 bg-red-500/[0.06] p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-red-200">
            <AlertTriangle size={12} /> Danger zone
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
            Deleting removes the original files from this device. Export a backup first if you may want them back.
          </p>
          {confirmClear ? (
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => setConfirmClear(false)} className="btn-ghost flex-1 !text-[11px]">
                Cancel
              </button>
              <button type="button" onClick={clearAll} disabled={busy !== null} className="flex-1 rounded-lg border border-red-400/50 bg-red-500/25 py-2 text-[11px] font-semibold text-red-100">
                {busy === 'clear' ? <Spinner size={12} /> : 'Delete everything'}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)} disabled={!models.length} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/15 py-2 text-[11px] font-semibold text-red-100 disabled:opacity-40">
              <Trash2 size={12} /> Delete all saved models
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
