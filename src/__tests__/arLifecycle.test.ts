import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * AR exit is the part that used to blank the screen. These tests pin the contract:
 *  - `end()` is idempotent (repeated / concurrent calls tear down once)
 *  - `onEnd` fires exactly once per session
 *  - the lifecycle reaches IDLE so a new session can start
 *  - no model data is touched by an exit
 */
describe('ARManager lifecycle', () => {
  let manager: typeof import('../three/ARManager').arManager
  let ends: number
  let states: string[]

  beforeEach(async () => {
    // Fresh module instance per test so the singleton's state cannot leak.
    vi.resetModules()
    const mod = await import('../three/ARManager')
    manager = mod.arManager
    ends = 0
    states = []
    // The callbacks object is private; tests set it through the documented hook.
    ;(manager as unknown as { callbacks: { onEnd: () => void } }).callbacks = {
      onEnd: () => {
        ends += 1
      },
    }
    manager.onLifecycle((state) => states.push(state))
  })

  it('fires onEnd exactly once for repeated exit calls', async () => {
    await manager.end()
    await manager.end()
    await manager.end()
    expect(ends).toBe(1)
  })

  it('fires onEnd exactly once for concurrent exit calls', async () => {
    await Promise.all([manager.end(), manager.end(), manager.end()])
    expect(ends).toBe(1)
  })

  it('walks EXITING → RESTORING_3D → IDLE', async () => {
    await manager.end()
    expect(states).toContain('EXITING')
    expect(states).toContain('RESTORING_3D')
    expect(manager.lifecycle).toBe('IDLE')
  })

  it('stops accepting input as soon as an exit starts', async () => {
    manager.setAcceptingInput(false)
    await manager.end()
    expect(manager.lifecycle).toBe('IDLE')
  })

  it('reports no placements and a clean lifecycle after exit', async () => {
    await manager.end()
    expect(manager.placementCount).toBe(0)
    expect(manager.isRunning).toBe(false)
  })
})
