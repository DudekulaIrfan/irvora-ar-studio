import { useEffect, useRef, useState } from 'react'
import { useModelStore } from '../store/modelStore'
import { useUIStore } from '../store/uiStore'
import { useStorageStore } from '../store/storageStore'
import { initPersistence, restoreLibrary, startAutoPersistence } from '../services/persistence'
import { sceneManager } from '../three/SceneManager'

/**
 * Boot-time persistence wiring:
 *   1. request persistent storage + repair any half-written rows
 *   2. rebuild every saved model from its stored bytes
 *   3. start mirroring store changes back into IndexedDB
 *
 * Restoration is guarded so React 19 StrictMode's double-effect cannot restore twice.
 */
export function usePersistentModels() {
  const [restoring, setRestoring] = useState(true)
  const [stage, setStage] = useState('Opening local storage…')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    let alive = true

    const run = async () => {
      const init = await initPersistence()
      if (!alive) return

      if (!init.ok) {
        setRestoring(false)
        setStage('Local storage unavailable')
        useUIStore.getState().toast({
          kind: 'warn',
          title: 'Local saving is unavailable',
          description: init.error ?? 'This browser blocked IndexedDB. Uploaded models will only last for this session.',
        })
        startAutoPersistence()
        return
      }

      setStage('Looking for saved models…')
      const result = await restoreLibrary((progress) => {
        if (alive) setStage(progress.stage)
      })
      if (!alive) return

      if (result.restored > 0) {
        useUIStore.getState().toast({
          kind: 'success',
          title: `${result.restored} saved model${result.restored === 1 ? '' : 's'} restored`,
          description: 'Rebuilt from this device’s local storage — transforms included.',
        })
        // Frame whatever was restored so the user lands on their scene.
        requestAnimationFrame(() => sceneManager.frameAll())
      }
      if (result.failed.length) {
        useUIStore.getState().toast({
          kind: 'warn',
          title: `${result.failed.length} model${result.failed.length === 1 ? '' : 's'} could not be restored`,
          description: result.failed.join(', ')
        })
      }

      startAutoPersistence()
      setRestoring(false)
    }

    void run()
    const unsubscribe = startAutoPersistence
    void unsubscribe

    return () => {
      alive = false
    }
  }, [])

  const restoredCount = useStorageStore((s) => s.restoredCount)
  const modelCount = useModelStore((s) => s.models.length)

  return { restoring: restoring && modelCount === 0, stage, restoredCount }
}
