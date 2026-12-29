import * as THREE from 'three'
import type { ModelRecord, Vec3 } from '../types'
import { appliedScale } from '../utils/units'
import { cloneModel, disposeObject } from '../utils/modelDimensions'

export type ARInteractionMode = 'move' | 'rotate' | 'scale'
export type ARMode = 'scan' | 'edit'

export interface ARTransformState {
  /** uniform scale multiplier relative to the 1:1 real-world size */
  scale: number
  /** yaw in degrees */
  yaw: number
  /** height above the detected surface, in metres */
  height: number
}

export interface ARStatus {
  phase?: string
  hint?: string
  hit?: boolean
  placed?: number
  selected?: string | null
  /** 'scan' = waiting for a tap to place, 'edit' = a model is placed and editable */
  mode?: ARMode
  transform?: ARTransformState | null
}

export interface ARManagerCallbacks {
  onStatus?: (status: ARStatus) => void
  onError?: (message: string, hint?: string) => void
  onEnd?: () => void
}

interface Placement {
  id: string
  recordId: string
  object: THREE.Object3D
  blob: THREE.Mesh
  anchorSpace?: XRAnchor
  /** meters-per-source-unit factor for this placement (for gesture scaling maths) */
  baseScale: number
  size: THREE.Vector3
  /** User manipulation applied *on top of* the real-world anchor pose. */
  userOffset: THREE.Vector3
  userYaw: number
  anchorPosition: THREE.Vector3
  anchorQuaternion: THREE.Quaternion
}

export interface ARSessionOptions {
  canvas: HTMLCanvasElement
  overlayRoot: HTMLElement
  records: ModelRecord[]
  activeRecordId: string | null
  callbacks: ARManagerCallbacks
}

const MAX_PLACEMENTS = 12
const UP = new THREE.Vector3(0, 1, 0)
const SMALL_ID = () => Math.random().toString(36).slice(2, 9)

function blobShadowTexture(): THREE.Texture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(0,0,0,0.55)')
  g.addColorStop(0.55, 'rgba(0,0,0,0.22)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Real immersive-AR session built on the WebXR Device API:
 *  - `immersive-ar` session with `hit-test` (required) and `dom-overlay`,
 *    `local-floor`, `anchors`, `light-estimation` (optional, feature-detected)
 *  - hit-test reticle that follows detected surfaces
 *  - tap-to-place, then drag / pinch / twist manipulation with anchors
 * Nothing here is simulated: if the device cannot run immersive AR the session
 * request fails and the caller falls back (Scene Viewer / Quick Look).
 */
export class ARManager {
  private renderer?: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(70, 1, 0.01, 60)
  private session?: XRSession
  private refSpace: XRReferenceSpace | null = null
  private viewerSpace?: XRReferenceSpace
  private hitTestSource?: XRHitTestSource
  private hitTestSourceRequested = false
  private lastHit: XRHitTestResult | null = null
  private reticleMatrix = new THREE.Matrix4()
  private hitPosition = new THREE.Vector3()
  private hitQuaternion = new THREE.Quaternion()
  private reticle?: THREE.Group
  private placements: Placement[] = []
  private mixers: THREE.AnimationMixer[] = []
  private callbacks: ARManagerCallbacks = {}
  private overlayRoot?: HTMLElement
  private canvas?: HTMLCanvasElement
  private records: ModelRecord[] = []
  private activeRecordId: string | null = null
  private selectedPlacement: string | null = null
  /** true while the next tap on a surface should place a model */
  private placementArmed = true
  /** active single-finger manipulation mode */
  private interactionMode: ARInteractionMode = 'move'
  private lastPlacedAt = 0
  /** pointer ids we deliberately ignore (they started on a UI control) */
  private ignoredPointers = new Set<number>()
  private blobTex?: THREE.Texture
  private running = false
  private hasDomOverlay = false
  private pointers = new Map<number, { x: number; y: number }>()
  private gesture: {
    mode: 'none' | 'drag' | 'pinch'
    startDistance: number
    startAngle: number
    baseScale: number
    baseYaw: number
    plane: THREE.Plane
    offset: THREE.Vector3
    moved: boolean
    longPressTimer?: number
    startedAt: number
    startPoint: { x: number; y: number }
    startX: number
    startY: number
  } = {
    mode: 'none',
    startDistance: 0,
    startAngle: 0,
    baseScale: 1,
    baseYaw: 0,
    plane: new THREE.Plane(),
    offset: new THREE.Vector3(),
    moved: false,
    startedAt: 0,
    startPoint: { x: 0, y: 0 },
    startX: 0,
    startY: 0,
  }

  get isRunning() {
    return this.running
  }

  get placementCount() {
    return this.placements.length
  }

  async start(options: ARSessionOptions): Promise<void> {
    const { canvas, overlayRoot, records, activeRecordId, callbacks } = options
    this.canvas = canvas
    this.overlayRoot = overlayRoot
    this.records = records
    this.activeRecordId = activeRecordId
    this.callbacks = callbacks

    const xr = navigator.xr
    if (!xr) throw new Error('navigator.xr is not available in this browser.')

    // ---- session -----------------------------------------------------------
    const withOverlay: XRSessionInit = {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['local-floor', 'anchors', 'dom-overlay', 'light-estimation'],
      domOverlay: { root: overlayRoot },
    }

    let session: XRSession
    try {
      session = await xr.requestSession('immersive-ar', withOverlay)
      this.hasDomOverlay = Boolean(session.domOverlayState)
    } catch (firstError) {
      // Retry without the DOM overlay (some browsers reject it) before giving up.
      console.warn('[AR Studio] immersive-ar request failed, retrying without dom-overlay:', firstError)
      try {
        session = await xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['local-floor', 'anchors'],
        })
        this.hasDomOverlay = false
      } catch (secondError) {
        const err = secondError as Error
        const notSupported = err?.name === 'NotSupportedError'
        const hint = notSupported
          ? 'This device/browser does not expose WebXR hit-testing, so in-page AR cannot start. Use Android Chrome on an ARCore-supported phone, or the Scene Viewer / Quick Look fallback.'
          : err?.name === 'SecurityError'
            ? 'The AR session needs a secure (HTTPS) context and camera permission.'
            : err?.name === 'NotAllowedError'
              ? 'Camera / AR permission was denied. Allow camera access and try again.'
              : undefined
        const message = notSupported
          ? 'In-page AR is not supported on this device or browser.'
          : err?.message || 'Failed to start the immersive AR session.'
        throw Object.assign(new Error(message), { hint, technical: err?.message })
      }
    }

    this.session = session

    // ---- renderer ----------------------------------------------------------
    canvas.width = Math.max(2, Math.floor(window.innerWidth))
    canvas.height = Math.max(2, Math.floor(window.innerHeight))
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(1)
    renderer.setSize(window.innerWidth, window.innerHeight, false)
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.xr.enabled = true
    this.renderer = renderer

    const refSpaceType = session.enabledFeatures?.includes('local-floor') ? 'local-floor' : 'local'
    renderer.xr.setReferenceSpaceType(refSpaceType as XRReferenceSpaceType)

    this.refSpace = await session.requestReferenceSpace(refSpaceType as XRReferenceSpaceType)
    this.viewerSpace = await session.requestReferenceSpace('viewer')
    await renderer.xr.setSession(session)

    // ---- scene -------------------------------------------------------------
    this.buildScene()

    session.addEventListener('end', this.onSessionEnd)
    if (!this.hasDomOverlay) {
      session.addEventListener('select', this.onXRSelect)
    }
    this.attachDomListeners(overlayRoot)
    this.running = true

    renderer.setAnimationLoop(this.onFrame)
    this.callbacks.onStatus?.({ phase: 'scanning', hint: 'Slowly move your phone to scan the floor or a flat surface.' })
  }

  private buildScene() {
    this.scene.background = null
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f9a, 2.1)
    this.scene.add(hemi)
    const dir = new THREE.DirectionalLight(0xffffff, 1.9)
    dir.position.set(1.5, 3, 1)
    this.scene.add(dir)

    this.blobTex = blobShadowTexture()
    this.reticle = this.buildReticle()
    this.reticle.visible = false
    this.scene.add(this.reticle)

    for (const record of this.records) {
      if (!record.visible) continue
      if (record.id !== this.activeRecordId) continue
      // The active model is placed on tap; nothing is added yet.
    }
  }

  private buildReticle(): THREE.Group {
    const group = new THREE.Group()
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.075, 0.095, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x25e0a6, transparent: true, opacity: 0.95, depthTest: false }),
    )
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.02, 0.13, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x5b9dff, transparent: true, opacity: 0.18, depthTest: false }),
    )
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.014, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x25e0a6, transparent: true, opacity: 1, depthTest: false }),
    )
    glow.renderOrder = 1
    ring.renderOrder = 2
    dot.renderOrder = 3
    group.add(glow, ring, dot)
    group.matrixAutoUpdate = false
    return group
  }

  // ------------------------------------------------------------------ frame

  private onFrame = (_time: number, frame?: XRFrame) => {
    const renderer = this.renderer
    const session = this.session
    if (!renderer || !session || !frame) return
    const refSpace = renderer.xr.getReferenceSpace() ?? this.refSpace
    if (!refSpace) return

    // Hit testing
    const viewerSpace = this.viewerSpace
    if (!this.hitTestSourceRequested && viewerSpace) {
      const requestHitTest = session.requestHitTestSource
      if (requestHitTest) {
        this.hitTestSourceRequested = true
        Promise.resolve(requestHitTest.call(session, { space: viewerSpace }))
          .then((source) => {
            this.hitTestSource = source
          })
          .catch((err) => console.warn('[AR Studio] Hit-test source unavailable:', err))
      }
    }

    if (this.hitTestSource && this.reticle) {
      const results = frame.getHitTestResults(this.hitTestSource)
      if (results.length > 0) {
        const pose = results[0].getPose(refSpace)
        this.lastHit = results[0]
        if (pose) {
          // The ring is only shown while a placement is actually armed, so a
          // placed model can be edited without new copies appearing.
          this.reticle.visible = this.placementArmed
          // The reticle object itself is matrix-driven, so decompose a copy to
          // read position / orientation for placement.
          this.reticleMatrix.fromArray(pose.transform.matrix)
          this.reticle.matrix.copy(this.reticleMatrix)
          this.reticleMatrix.decompose(this.hitPosition, this.hitQuaternion, new THREE.Vector3())
          this.callbacks.onStatus?.({
            phase: this.placementArmed ? 'placing' : 'placed',
            hit: true,
            hint: this.placementArmed
              ? 'Surface detected — tap the ground once to place your model.'
              : this.selectedPlacement
                ? 'Drag to move · pinch to scale · twist to rotate.'
                : 'Tap your model to edit it, or “Add another” to place a second one.',
          })
        }
      } else {
        this.lastHit = null
        this.reticle.visible = false
        this.callbacks.onStatus?.({ phase: 'scanning', hit: false, hint: 'Keep moving your phone slowly to find a flat surface.' })
      }
    }

    // Anchored placements follow the real world, with the user's own
    // move/rotate applied as an offset on top of the anchor pose.
    for (const placement of this.placements) {
      const anchor = placement.anchorSpace
      if (!anchor) continue
      const pose = frame.getPose(anchor.anchorSpace ?? anchor, refSpace)
      if (!pose) continue
      const matrix = new THREE.Matrix4().fromArray(pose.transform.matrix)
      matrix.decompose(placement.anchorPosition, placement.anchorQuaternion, new THREE.Vector3())
      placement.object.position.copy(placement.anchorPosition).add(placement.userOffset)
      placement.object.quaternion.copy(placement.anchorQuaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, placement.userYaw))
      placement.blob.position.set(placement.object.position.x, placement.object.position.y + 0.002, placement.object.position.z)
    }

    for (const mixer of this.mixers) mixer.update(1 / 60)

    renderer.render(this.scene, this.camera)
  }

  // -------------------------------------------------------------- placement

  private get record(): ModelRecord | undefined {
    return this.records.find((r) => r.id === this.activeRecordId) ?? this.records[0]
  }

  setActiveRecord(recordId: string) {
    this.activeRecordId = recordId
    this.callbacks.onStatus?.({ hint: 'Model selected — tap a surface to place it.' })
  }

  placeAtReticle(): boolean {
    const record = this.record
    const reticle = this.reticle
    if (!record || !this.lastHit || !reticle || !reticle.visible) return false
    // Exactly one model per tap: debounce duplicate pointer/select events.
    const now = Date.now()
    if (now - this.lastPlacedAt < 350) return false
    if (this.placements.length >= MAX_PLACEMENTS) {
      this.callbacks.onError?.('Maximum number of placed models reached.', 'Delete a placed model to free up memory on this device.')
      return false
    }

    const object = new THREE.Group()
    const model = cloneModel(record.asset.object)
    object.add(model)
    const k = appliedScale(record)
    object.scale.set(k * record.scale[0], k * record.scale[1], k * record.scale[2])

    // Only yaw from the hit pose so the model stays upright on the surface.
    const yaw = this.hitYaw()
    object.rotation.set(0, yaw, 0)
    object.position.copy(this.hitPosition)
    this.scene.add(object)

    const box = new THREE.Box3().setFromObject(object)
    const size = box.getSize(new THREE.Vector3())

    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, opacity: 0.9 }),
    )
    const radius = Math.max(size.x, size.z) * 0.62
    blob.scale.setScalar(Math.max(radius, 0.05))
    blob.position.set(object.position.x, object.position.y + 0.002, object.position.z)
    blob.renderOrder = -1
    this.scene.add(blob)

    const placement: Placement = {
      id: SMALL_ID(),
      recordId: record.id,
      object,
      blob,
      baseScale: k * record.scale[0],
      size,
      userOffset: new THREE.Vector3(),
      userYaw: 0,
      anchorPosition: object.position.clone(),
      anchorQuaternion: object.quaternion.clone(),
    }
    this.placements.push(placement)

    if (record.asset.animations.length) {
      const mixer = new THREE.AnimationMixer(model)
      record.asset.animations.forEach((clip) => mixer.clipAction(clip).play())
      this.mixers.push(mixer)
    }

    // Prefer a real world anchor so the model stays put while walking around.
    const hit = this.lastHit as XRHitTestResult & { createAnchor?: () => Promise<XRAnchor> }
    if (this.session?.enabledFeatures?.includes('anchors') && typeof hit.createAnchor === 'function') {
      hit
        .createAnchor()
        .then((anchor) => {
          placement.anchorSpace = anchor
        })
        .catch((err) => console.warn('[AR Studio] Anchor creation failed, using static position:', err))
    }

    this.lastPlacedAt = now
    // The model is placed: stop placing and switch to editing so a second tap
    // (or any UI tap) can never drop another copy.
    this.placementArmed = false
    if (this.reticle) this.reticle.visible = false
    this.interactionMode = 'move'
    this.selectPlacement(placement.id)
    this.callbacks.onStatus?.({
      placed: this.placements.length,
      selected: placement.id,
      mode: 'edit',
      hint: 'Placed. Drag to move, pinch to scale, twist to rotate — or use the controls below.',
    })
    this.emitTransform()
    return true
  }

  /** Re-arm placement so the next ground tap drops exactly one new model. */
  armPlacement(): boolean {
    if (this.placements.length >= MAX_PLACEMENTS) {
      this.callbacks.onError?.('Maximum number of placed models reached.', 'Delete a placed model first.')
      return false
    }
    this.placementArmed = true
    this.selectPlacement(null)
    this.callbacks.onStatus?.({
      mode: 'scan',
      placed: this.placements.length,
      hit: false,
      hint: 'Move your phone to find the floor, then tap once to place the next model.',
    })
    return true
  }

  getPlacementState(): { mode: ARMode; armed: boolean; count: number; selected: string | null; interaction: ARInteractionMode } {
    return {
      mode: this.placements.length && !this.placementArmed ? 'edit' : 'scan',
      armed: this.placementArmed,
      count: this.placements.length,
      selected: this.selectedPlacement,
      interaction: this.interactionMode,
    }
  }

  setInteractionMode(mode: ARInteractionMode) {
    this.interactionMode = mode
    this.callbacks.onStatus?.({
      hint:
        mode === 'move'
          ? 'Drag with one finger to slide the model across the floor.'
          : mode === 'rotate'
            ? 'Drag left/right with one finger to rotate the model.'
            : 'Drag up/down with one finger to resize the model.',
    })
  }

  /** Current transform of the selected placement, for the on-screen controls. */
  getSelectedTransform(): ARTransformState | null {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return null
    return {
      scale: placement.object.scale.x / (placement.baseScale || 1),
      yaw: (((placement.anchorSpace ? placement.userYaw : placement.object.rotation.y) * 180) / Math.PI + 360) % 360,
      height: placement.object.position.y - (placement.anchorSpace ? placement.anchorPosition.y : 0),
    }
  }

  /** Absolute uniform scale multiplier (1 = configured 1:1 real-world size). */
  setSelectedScale(factor: number) {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    const clamped = Math.min(6, Math.max(0.1, factor))
    placement.object.scale.setScalar(placement.baseScale * clamped)
    const radius = Math.max(placement.size.x, placement.size.z) * 0.62 * clamped
    placement.blob.scale.setScalar(Math.max(radius, 0.04))
    this.emitTransform()
  }

  setSelectedYawDegrees(degrees: number) {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    const yaw = (((degrees % 360) + 360) % 360) * (Math.PI / 180)
    if (placement.anchorSpace) {
      placement.userYaw = yaw
      placement.object.quaternion.copy(placement.anchorQuaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw))
    } else {
      placement.object.rotation.y = yaw
    }
    this.emitTransform()
  }

  setSelectedHeight(height: number) {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    const base = placement.anchorSpace ? placement.anchorPosition.y : placement.object.position.y - this.getSelectedTransform()!.height
    this.setPlacementPosition(placement, placement.object.position.clone().setY(base + Math.max(0, height)))
    this.emitTransform()
  }

  private emitTransform() {
    this.callbacks.onStatus?.({ selected: this.selectedPlacement, transform: this.getSelectedTransform() })
  }

  /** Yaw-only orientation from the detected surface so models stay upright. */
  private hitYaw(): number {
    return new THREE.Euler().setFromQuaternion(this.hitQuaternion, 'YXZ').y
  }

  /** Moves a placement in world space (anchor-aware). */
  private setPlacementPosition(placement: Placement, position: THREE.Vector3) {
    if (placement.anchorSpace) {
      placement.userOffset.copy(position).sub(placement.anchorPosition)
    } else {
      placement.object.position.copy(position)
    }
    placement.blob.position.set(position.x, position.y + 0.002, position.z)
  }

  private rotatePlacement(placement: Placement, delta: number) {
    if (placement.anchorSpace) {
      placement.userYaw += delta
      placement.object.quaternion.copy(placement.anchorQuaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, placement.userYaw))
    } else {
      placement.object.rotation.y += delta
    }
  }

  private selectPlacement(id: string | null) {
    this.selectedPlacement = id
    this.callbacks.onStatus?.({
      selected: id,
      mode: id ? 'edit' : this.placementArmed ? 'scan' : 'edit',
      transform: this.getSelectedTransform(),
    })
  }

  removePlacement(id?: string) {
    const targetId = id ?? this.selectedPlacement
    if (!targetId) return false
    const placement = this.placements.find((p) => p.id === targetId)
    if (!placement) return false
    this.scene.remove(placement.object)
    this.scene.remove(placement.blob)
    disposeObject(placement.object)
    placement.blob.geometry.dispose()
    ;(placement.blob.material as THREE.Material).dispose()
    placement.anchorSpace?.delete?.()
    this.placements = this.placements.filter((p) => p.id !== targetId)
    this.selectedPlacement = null
    if (this.placements.length === 0) {
      // Nothing left to edit — arm placement again so the next tap drops a model.
      this.placementArmed = true
      if (this.reticle) this.reticle.visible = Boolean(this.lastHit)
    }
    this.callbacks.onStatus?.({
      placed: this.placements.length,
      selected: null,
      transform: null,
      mode: this.placementArmed ? 'scan' : 'edit',
      hint: this.placements.length
        ? 'Model deleted. Tap another model to edit it, or “Add another” to place a new one.'
        : 'Move your phone to scan the floor, then tap once to place your model.',
    })
    return true
  }

  clearAll() {
    for (const placement of [...this.placements]) this.removePlacement(placement.id)
  }

  resetPlacement() {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    placement.userOffset.set(0, 0, 0)
    placement.userYaw = 0
    placement.object.position.copy(placement.anchorSpace ? placement.anchorPosition : placement.object.position)
    if (placement.anchorSpace) placement.object.quaternion.copy(placement.anchorQuaternion)
    else placement.object.rotation.set(0, 0, 0)
    placement.object.scale.setScalar(placement.baseScale)
    this.setPlacementPosition(placement, placement.object.position.clone())
  }

  scaleSelected(factor: number) {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    placement.object.scale.multiplyScalar(factor)
    const radius = Math.max(placement.size.x, placement.size.z) * 0.62 * placement.object.scale.x / placement.baseScale
    placement.blob.scale.setScalar(Math.max(radius, 0.05))
  }

  rotateSelected(deltaRadians: number) {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    this.rotatePlacement(placement, deltaRadians)
  }

  /** Nudge the selected model in world space (used by the on-screen D-pad). */
  nudgeSelected(dx: number, dz: number) {
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return
    const next = placement.object.position.clone().add(new THREE.Vector3(dx, 0, dz))
    this.setPlacementPosition(placement, next)
  }

  // --------------------------------------------------------------- gestures

  private attachDomListeners(root: HTMLElement) {
    this.detachDomListeners(root)
    root.addEventListener('pointerdown', this.onPointerDown)
    root.addEventListener('pointermove', this.onPointerMove)
    root.addEventListener('pointerup', this.onPointerUp)
    root.addEventListener('pointercancel', this.onPointerUp)
  }

  private detachDomListeners(root: HTMLElement) {
    root.removeEventListener('pointerdown', this.onPointerDown)
    root.removeEventListener('pointermove', this.onPointerMove)
    root.removeEventListener('pointerup', this.onPointerUp)
    root.removeEventListener('pointercancel', this.onPointerUp)
  }

  private rayFrom(clientX: number, clientY: number): THREE.Raycaster {
    const rect = this.canvas?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(ndc, this.camera)
    return raycaster
  }

  private pickPlacement(clientX: number, clientY: number): Placement | null {
    const raycaster = this.rayFrom(clientX, clientY)
    const objects = this.placements.map((p) => p.object)
    const hits = raycaster.intersectObjects(objects, true)
    if (!hits.length) return null
    // Walk up the hierarchy: the hit is a deep mesh inside the placement group.
    let node: THREE.Object3D | null = hits[0].object
    while (node) {
      const owner = this.placements.find((p) => p.object === node)
      if (owner) return owner
      node = node.parent
    }
    return null
  }

  /**
   * True when the pointer started on one of our own UI controls. Those taps must
   * never reach the placement / transform gestures — otherwise pressing “Scale”
   * inside DOM-overlay would also drop a model (this was the duplicate-placement bug).
   */
  private isControlTarget(event: PointerEvent): boolean {
    const target = event.target as HTMLElement | null
    return Boolean(target?.closest?.('[data-ar-control]'))
  }

  private onPointerDown = (event: PointerEvent) => {
    if (this.isControlTarget(event)) {
      this.ignoredPointers.add(event.pointerId)
      return
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (this.pointers.size === 1) {
      const picked = this.pickPlacement(event.clientX, event.clientY)
      if (picked) this.selectPlacement(picked.id)
      this.gesture.mode = picked ? 'drag' : 'none'
      this.gesture.startedAt = performance.now()
      this.gesture.startPoint = { x: event.clientX, y: event.clientY }
      this.gesture.moved = false
      this.gesture.startX = event.clientX
      this.gesture.startY = event.clientY
      if (picked) {
        this.gesture.baseScale = picked.object.scale.x
        this.gesture.baseYaw = picked.anchorSpace ? picked.userYaw : picked.object.rotation.y
      }
      if (picked) {
        const placement = picked
        this.gesture.plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), placement.object.position)
        const raycaster = this.rayFrom(event.clientX, event.clientY)
        const point = new THREE.Vector3()
        if (raycaster.ray.intersectPlane(this.gesture.plane, point)) {
          this.gesture.offset.copy(placement.object.position).sub(point)
        } else {
          this.gesture.mode = 'none'
        }
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.gesture.mode = 'pinch'
      this.gesture.startDistance = Math.hypot(a.x - b.x, a.y - b.y)
      this.gesture.startAngle = Math.atan2(b.y - a.y, b.x - a.x)
      const placement = this.placements.find((p) => p.id === this.selectedPlacement)
      if (placement) {
        this.gesture.baseScale = placement.object.scale.x
        this.gesture.baseYaw = placement.anchorSpace ? placement.userYaw : placement.object.rotation.y
      }
    }
  }

  private onPointerMove = (event: PointerEvent) => {
    if (this.ignoredPointers.has(event.pointerId)) return
    if (!this.pointers.has(event.pointerId)) return
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const placement = this.placements.find((p) => p.id === this.selectedPlacement)
    if (!placement) return

    const travelX = event.clientX - this.gesture.startX
    const travelY = event.clientY - this.gesture.startY
    if (Math.hypot(travelX, travelY) > 8) this.gesture.moved = true

    if (this.pointers.size === 1 && this.gesture.mode === 'drag') {
      if (this.interactionMode === 'move') {
        // Slide across the detected surface plane.
        const raycaster = this.rayFrom(event.clientX, event.clientY)
        const point = new THREE.Vector3()
        this.gesture.plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), placement.object.position)
        if (raycaster.ray.intersectPlane(this.gesture.plane, point)) {
          this.setPlacementPosition(placement, point.add(this.gesture.offset))
          this.emitTransform()
        }
      } else if (this.interactionMode === 'rotate') {
        // Horizontal drag = yaw.
        const yaw = this.gesture.baseYaw + travelX * 0.012
        if (placement.anchorSpace) {
          placement.userYaw = yaw
          placement.object.quaternion.copy(placement.anchorQuaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw))
        } else {
          placement.object.rotation.y = yaw
        }
        this.emitTransform()
      } else {
        // Vertical drag = uniform scale.
        const factor = Math.min(6, Math.max(0.1, 1 - travelY * 0.004))
        placement.object.scale.setScalar(this.gesture.baseScale * factor)
        const radius = (Math.max(placement.size.x, placement.size.z) * 0.62 * placement.object.scale.x) / placement.baseScale
        placement.blob.scale.setScalar(Math.max(radius, 0.04))
        this.emitTransform()
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      if (this.gesture.startDistance > 0) {
        const factor = distance / this.gesture.startDistance
        placement.object.scale.setScalar(this.gesture.baseScale * factor)
        const radius = (Math.max(placement.size.x, placement.size.z) * 0.62 * placement.object.scale.x) / placement.baseScale
        placement.blob.scale.setScalar(Math.max(radius, 0.05))
        if (placement.anchorSpace) {
          placement.userYaw = this.gesture.baseYaw + (angle - this.gesture.startAngle)
          placement.object.quaternion
            .copy(placement.anchorQuaternion)
            .multiply(new THREE.Quaternion().setFromAxisAngle(UP, placement.userYaw))
        } else {
          placement.object.rotation.y = this.gesture.baseYaw + (angle - this.gesture.startAngle)
        }
        this.gesture.moved = true
        this.emitTransform()
      }
    }
  }

  private onPointerUp = (event: PointerEvent) => {
    if (this.ignoredPointers.delete(event.pointerId)) return
    const wasSingle = this.pointers.size === 1
    this.pointers.delete(event.pointerId)
    const duration = performance.now() - this.gesture.startedAt
    const moved = this.gesture.moved
    const wasDrag = this.gesture.mode === 'drag'
    this.gesture.mode = 'none'

    if (wasDrag) this.emitTransform()
    if (!wasSingle || moved || duration >= 420) return

    // A tap. Select a model if one is under the finger…
    const picked = this.pickPlacement(event.clientX, event.clientY)
    if (picked) {
      this.selectPlacement(picked.id)
      this.callbacks.onStatus?.({
        hint: 'Selected — drag to move, pinch to resize, twist to rotate.',
      })
      return
    }

    // …otherwise place exactly one model, and only when placement is armed.
    if (this.placementArmed && this.reticle?.visible) {
      this.placeAtReticle()
      return
    }

    this.callbacks.onStatus?.({
      hint: this.placements.length
        ? 'Tap your model to edit it, or press “Add another” to place a new one.'
        : 'No surface detected yet — move your phone slowly over the floor.',
    })
  }

  private onXRSelect = () => {
    // Used only when the DOM overlay is unavailable (no on-screen UI to touch).
    if (this.placementArmed && this.reticle?.visible) this.placeAtReticle()
  }

  private onSessionEnd = () => {
    this.cleanup()
    this.callbacks.onEnd?.()
  }

  async end(): Promise<void> {
    // No live session (start failed or already ended) — just restore the viewer.
    if (!this.session) {
      if (this.running) this.cleanup()
      this.callbacks.onEnd?.()
      return
    }
    try {
      await this.session.end()
    } catch (err) {
      console.warn('[AR Studio] session.end() failed:', err)
      this.cleanup()
      this.callbacks.onEnd?.()
    }
  }

  private cleanup() {
    this.running = false
    this.renderer?.setAnimationLoop(null)
    if (this.overlayRoot) this.detachDomListeners(this.overlayRoot)
    this.session?.removeEventListener('end', this.onSessionEnd)
    this.session?.removeEventListener('select', this.onXRSelect)
    try {
      this.hitTestSource?.cancel()
    } catch {
      /* noop */
    }
    this.hitTestSource = undefined
    this.hitTestSourceRequested = false
    this.mixers = []
    for (const placement of this.placements) {
      disposeObject(placement.object)
      placement.blob.geometry.dispose()
      ;(placement.blob.material as THREE.Material).dispose()
      placement.anchorSpace?.delete?.()
    }
    this.placements = []
    this.reticle?.traverse((child) => {
      const mesh = child as THREE.Mesh
      mesh.geometry?.dispose?.()
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      mats.forEach((m) => m.dispose())
    })
    this.scene.clear()
    this.blobTex?.dispose()
    this.renderer?.dispose()
    this.renderer = undefined
    this.session = undefined
    this.refSpace = null
    this.viewerSpace = undefined
    this.lastHit = null
    this.reticle = undefined
    this.pointers.clear()
    this.ignoredPointers.clear()
    this.placementArmed = true
    this.selectedPlacement = null
    this.lastPlacedAt = 0
  }

  get debugInfo() {
    return {
      running: this.running,
      placements: this.placements.length,
      domOverlay: this.hasDomOverlay,
      features: this.session?.enabledFeatures ?? [],
      referenceSpace: this.session ? this.renderer?.xr.getReferenceSpace()?.constructor?.name : null,
      anchors: this.placements.filter((p) => p.anchorSpace).length,
    }
  }
}

export const ARModelScaleToMeters = (record: ModelRecord): Vec3 =>
  record.naturalSize.map((v) => v * appliedScale(record) * record.scale[0]) as Vec3

export const arManager = new ARManager()
