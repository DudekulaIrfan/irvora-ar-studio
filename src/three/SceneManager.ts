import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { useModelStore } from '../store/modelStore'
import { useViewerStore } from '../store/viewerStore'
import type { EnvPreset, ModelRecord, Vec3 } from '../types'
import { appliedScale } from '../utils/units'
import { cloneModel, disposeObject } from '../utils/modelDimensions'
import { disposeClone } from '../services/storage/assetRepository'

const EPS = 1e-4
const near = (a: number, b: number) => Math.abs(a - b) < EPS
const sameVec = (v: THREE.Vector3, a: Vec3) => near(v.x, a[0]) && near(v.y, a[1]) && near(v.z, a[2])

const ENV_TINTS: Record<EnvPreset, { exposure: number; envIntensity: number; key: number; keyColor: number; skyColor: number; fillColor: number }> = {
  studio: { exposure: 1.05, envIntensity: 1, key: 2.4, keyColor: 0xffffff, skyColor: 0xdfe9ff, fillColor: 0x2b3444 },
  sunset: { exposure: 1.0, envIntensity: 0.85, key: 3.0, keyColor: 0xffb27a, skyColor: 0xffd9b8, fillColor: 0x35202a },
  warehouse: { exposure: 0.95, envIntensity: 1.25, key: 1.7, keyColor: 0xe9f2ff, skyColor: 0xc9d8ea, fillColor: 0x1c2431 },
  neutral: { exposure: 1.0, envIntensity: 0.85, key: 2.0, keyColor: 0xffffff, skyColor: 0xe6e9ee, fillColor: 0x2a2f38 },
  night: { exposure: 1.1, envIntensity: 0.45, key: 1.2, keyColor: 0x9db8ff, skyColor: 0x2a3550, fillColor: 0x141a26 },
}

const BACKGROUNDS: Record<string, number> = {
  studio: 0x0b0f16,
  dark: 0x05070a,
  light: 0xdfe4ec,
  gradient: 0x0b0f16,
}

function gradientTexture(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, '#1b2739')
  g.addColorStop(0.55, '#10161f')
  g.addColorStop(1, '#05070a')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 16, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.mapping = THREE.EquirectangularReflectionMapping
  return tex
}

export interface SceneManagerEvents {
  onSelect?: (id: string | null) => void
  onReady?: () => void
}

/**
 * Owns the WebGL renderer, scene, cameras, gizmo and the loaded model objects for
 * the non-immersive 3D viewer. React components stay declarative and talk to this
 * class through the zustand stores.
 */
export class SceneManager {
  renderer!: THREE.WebGLRenderer
  scene = new THREE.Scene()
  perspectiveCamera = new THREE.PerspectiveCamera(45, 1, 0.01, 400)
  orthographicCamera = new THREE.OrthographicCamera(-5, 5, 5, -5, -200, 400)
  activeCamera: THREE.Camera = this.perspectiveCamera
  controls!: OrbitControls
  transformControls!: TransformControls
  grid!: THREE.GridHelper
  axes!: THREE.AxesHelper
  ground!: THREE.Mesh
  contentRoot = new THREE.Group()
  private keyLight!: THREE.DirectionalLight
  private hemisphere!: THREE.HemisphereLight
  private mixer?: THREE.AnimationMixer
  private animatedId: string | null = null
  private objects = new Map<string, THREE.Object3D>()
  private models = new Map<string, ModelRecord>()
  private thumbnails = new Map<string, string>()
  private envMap?: THREE.Texture
  private gradient?: THREE.Texture
  private unsubscribe: (() => void)[] = []
  private resizeObserver?: ResizeObserver
  private lastFrameTime = performance.now()
  private container!: HTMLElement
  private initialized = false
  private selectedId: string | null = null
  private pointerDown = { x: 0, y: 0, time: 0 }
  events: SceneManagerEvents = {}

  init(canvas: HTMLCanvasElement, container: HTMLElement, events: SceneManagerEvents = {}) {
    if (this.initialized) return this
    this.initialized = true
    this.events = events
    this.container = container

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene.add(this.contentRoot)
    this.perspectiveCamera.position.set(2.2, 1.8, 3.2)
    this.orthographicCamera.position.set(2.2, 1.8, 3.2)

    this.controls = new OrbitControls(this.perspectiveCamera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.minDistance = 0.15
    this.controls.maxDistance = 60
    this.controls.target.set(0, 0.7, 0)
    this.controls.screenSpacePanning = true

    const dir = new THREE.DirectionalLight(0xffffff, 2.4)
    dir.position.set(3.2, 5.5, 2.6)
    dir.castShadow = true
    dir.shadow.mapSize.set(2048, 2048)
    dir.shadow.bias = -0.0006
    dir.shadow.normalBias = 0.02
    const shadowCam = dir.shadow.camera
    shadowCam.near = 0.5
    shadowCam.far = 30
    shadowCam.left = -6
    shadowCam.right = 6
    shadowCam.top = 6
    shadowCam.bottom = -6
    this.keyLight = dir
    this.scene.add(dir)

    this.hemisphere = new THREE.HemisphereLight(0xdfe9ff, 0x2b3444, 0.9)
    this.scene.add(this.hemisphere)

    this.grid = new THREE.GridHelper(20, 40, 0x2f3d4f, 0x1a222d)
    const gridMat = this.grid.material as THREE.Material
    gridMat.transparent = true
    gridMat.opacity = 0.85
    this.grid.position.y = 0.001
    this.scene.add(this.grid)

    this.axes = new THREE.AxesHelper(1.2)
    this.axes.visible = false
    this.scene.add(this.axes)

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.32 }))
    this.ground.rotation.x = -Math.PI / 2
    this.ground.receiveShadow = true
    this.scene.add(this.ground)

    this.transformControls = new TransformControls(this.perspectiveCamera, canvas)
    this.transformControls.setSize(0.9)
    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.controls.enabled = !event.value
    })
    this.transformControls.addEventListener('mouseDown', () => this.pushHistory())
    this.transformControls.addEventListener('objectChange', () => this.writeBackTransform())
    const helper = this.transformControls.getHelper()
    helper.visible = false
    this.scene.add(helper)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.gradient = gradientTexture()

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointerup', this.onPointerUp)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    this.applyViewerOptions(useViewerStore.getState())
    this.connectStores()

    canvas.addEventListener('webglcontextlost', this.onContextLost, false)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false)

    this.renderer.setAnimationLoop(this.animate)
    this.loopRunning = true
    return this
  }

  // ------------------------------------------------------- context recovery

  private contextLost = false
  private loopRunning = false

  private onContextLost = (event: Event) => {
    event.preventDefault()
    this.contextLost = true
    console.warn('[AR Studio] WebGL context lost — waiting for the browser to restore it.')
    useViewerStore.getState().set('rendererLost', true)
  }

  private onContextRestored = () => {
    this.contextLost = false
    console.warn('[AR Studio] WebGL context restored — rebuilding the render loop.')
    useViewerStore.getState().set('rendererLost', false)
    this.renderOnce()
    this.resume()
  }

  /** True when the viewer can actually draw right now. */
  isHealthy(): boolean {
    const renderer = this.renderer
    if (!renderer) return false
    const gl = renderer.getContext()
    if (!gl || gl.isContextLost()) return false
    const canvas = renderer.domElement
    return canvas.width > 0 && canvas.height > 0
  }

  /** Renders one frame synchronously (used before/after mode switches). */
  renderOnce(): boolean {
    if (!this.isHealthy()) return false
    try {
      this.controls.update()
      this.renderer.render(this.scene, this.activeCamera)
      return true
    } catch (error) {
      console.error('[AR Studio] Render failed:', error)
      return false
    }
  }

  /**
   * Last-resort recovery used by the AR exit path and the error screen: make sure
   * the loop is running, the canvas is sized and a frame is actually drawn.
   */
  recover(): boolean {
    if (!this.renderer) return false
    this.resize()
    this.syncModels(useModelStore.getState().models)
    this.setActive(useModelStore.getState().activeId)
    const drew = this.renderOnce()
    this.resume()
    return drew
  }

  // ---------------------------------------------------------------- store sync

  private connectStores() {
    this.unsubscribe.push(
      useViewerStore.subscribe((state, prev) => {
        if (state !== prev) this.applyViewerOptions(state)
      }),
    )
    this.unsubscribe.push(
      useModelStore.subscribe((state, prev) => {
        if (state.models === prev.models && state.activeId === prev.activeId) return
        this.syncModels(state.models)
        this.setActive(state.activeId)
      }),
    )
    this.syncModels(useModelStore.getState().models)
    this.setActive(useModelStore.getState().activeId)
  }

  applyViewerOptions(state: ReturnType<typeof useViewerStore.getState>) {
    const tint = ENV_TINTS[state.env]
    this.renderer.toneMappingExposure = tint.exposure
    this.scene.environment = this.envMap ?? null
    this.scene.environmentIntensity = tint.envIntensity * state.envIntensity
    this.keyLight.intensity = tint.key
    this.keyLight.color.setHex(tint.keyColor)
    this.hemisphere.color.setHex(tint.skyColor)
    this.hemisphere.groundColor.setHex(tint.fillColor)
    this.grid.visible = state.grid
    this.axes.visible = state.axes
    this.ground.visible = state.shadows
    this.keyLight.castShadow = state.shadows
    this.controls.autoRotate = state.autoRotate
    this.controls.autoRotateSpeed = 1.2

    // Background
    if (state.background === 'gradient') {
      this.scene.background = this.gradient ?? null
      this.scene.backgroundBlurriness = 0.6
    } else {
      this.scene.background = new THREE.Color(BACKGROUNDS[state.background] ?? 0x0b0f16)
    }

    // Camera
    if (state.cameraType === 'orthographic' && this.activeCamera !== this.orthographicCamera) {
      this.swapCamera(this.orthographicCamera)
    } else if (state.cameraType === 'perspective' && this.activeCamera !== this.perspectiveCamera) {
      this.swapCamera(this.perspectiveCamera)
    }

    // Gizmo
    this.transformControls.setMode(state.transformMode)
    const helper = this.transformControls.getHelper()
    helper.visible = Boolean(state.gizmo && this.selectedId)

    // Wireframe
    for (const [, object] of this.objects) this.applyWireframe(object, state.wireframe)
  }

  private swapCamera(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
    const prev = this.activeCamera
    const target = this.controls.target.clone()
    this.activeCamera = camera
    camera.position.copy(prev.position)
    camera.lookAt(target)
    if (camera instanceof THREE.OrthographicCamera) {
      const frustum = this.orthoFrustumSize()
      camera.left = -frustum
      camera.right = frustum
      camera.top = frustum
      camera.bottom = -frustum
      camera.updateProjectionMatrix()
    }
    this.controls.object = camera
    this.controls.update()
    this.transformControls.camera = camera as THREE.PerspectiveCamera
    this.resize()
  }

  private orthoFrustumSize() {
    const distance = this.activeCamera.position.distanceTo(this.controls.target)
    return Math.max(0.5, distance * 0.42)
  }

  private applyWireframe(object: THREE.Object3D, wireframe: boolean) {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        const m = mat as THREE.MeshStandardMaterial
        if (m && 'wireframe' in m) m.wireframe = wireframe
      }
    })
  }

  syncModels(records: ModelRecord[]) {
    const seen = new Set<string>()
    for (const record of records) {
      seen.add(record.id)
      this.models.set(record.id, record)
      let object = this.objects.get(record.id)
      if (!object) {
        object = new THREE.Group()
        object.name = `instance:${record.id}`
        object.add(cloneModel(record.asset.object))
        object.userData.modelId = record.id
        this.contentRoot.add(object)
        this.objects.set(record.id, object)
        this.syncTransform(record, object)

        if (record.asset.animations.length) {
          this.playAnimation(record, object)
        }
      } else {
        this.syncTransform(record, object)
      }
      object.visible = record.visible
      this.applyWireframe(object, useViewerStore.getState().wireframe)
    }

    for (const [id, object] of [...this.objects]) {
      if (seen.has(id)) continue
      // The instance only *shares* geometry/materials with the model asset, so it
      // must be detached with disposeClone() — disposing shared buffers is what
      // used to make models disappear after returning from AR.
      disposeClone(object)
      this.objects.delete(id)
    }
    this.models.forEach((_v, key) => {
      if (!seen.has(key)) this.models.delete(key)
    })

    const active = useModelStore.getState().activeId
    if (active) {
      const object = this.objects.get(active)
      if (object && this.transformControls.object !== object) this.transformControls.attach(object)
    }
    this.updateOrthoZoom()
  }

  private syncTransform(record: ModelRecord, object: THREE.Object3D) {
    if (!sameVec(object.position, record.position)) object.position.set(...record.position)
    if (!near(object.rotation.x, record.rotation[0]) || !near(object.rotation.y, record.rotation[1]) || !near(object.rotation.z, record.rotation[2])) {
      object.rotation.set(record.rotation[0], record.rotation[1], record.rotation[2])
    }
    const k = appliedScale(record)
    const target = new THREE.Vector3(record.scale[0] * k, record.scale[1] * k, record.scale[2] * k)
    if (!near(object.scale.x, target.x) || !near(object.scale.y, target.y) || !near(object.scale.z, target.z)) {
      object.scale.copy(target)
    }
  }

  private playAnimation(record: ModelRecord, object: THREE.Object3D) {
    if (this.animatedId === record.id) return
    this.mixer?.stopAllAction()
    this.mixer = new THREE.AnimationMixer(object)
    for (const clip of record.asset.animations) {
      const action = this.mixer.clipAction(clip)
      action.play()
    }
    this.animatedId = record.id
  }

  setActive(id: string | null) {
    this.selectedId = id
    const object = id ? this.objects.get(id) : undefined
    const helper = this.transformControls?.getHelper()
    if (object) {
      const record = this.models.get(id!)
      if (record?.locked) {
        this.transformControls.detach()
        if (helper) helper.visible = false
      } else {
        this.transformControls.attach(object)
        if (helper) helper.visible = useViewerStore.getState().gizmo
      }
    } else {
      this.transformControls.detach()
      if (helper) helper.visible = false
    }
  }

  private pushHistory() {
    const id = useModelStore.getState().activeId
    if (!id) return
    const model = useModelStore.getState().models.find((m) => m.id === id)
    if (!model) return
    useModelStore.setState((state) => ({
      past: [
        ...state.past.slice(-49),
        {
          id: model.id,
          position: [...model.position] as Vec3,
          rotation: [...model.rotation] as Vec3,
          scale: [...model.scale] as Vec3,
          unit: model.unit,
          realScale: model.realScale,
        },
      ],
      future: [],
    }))
  }

  /** Gizmo → store */
  private writeBackTransform() {
    const id = this.selectedId
    if (!id) return
    const object = this.objects.get(id)
    const record = this.models.get(id)
    if (!object || !record) return
    const k = appliedScale(record) || 1
    useModelStore.getState().updateModel(
      id,
      {
        position: [object.position.x, object.position.y, object.position.z] as Vec3,
        rotation: [object.rotation.x, object.rotation.y, object.rotation.z] as Vec3,
        scale: [object.scale.x / k, object.scale.y / k, object.scale.z / k] as Vec3,
      },
      { record: false },
    )
  }

  // -------------------------------------------------------------- interactions

  private onPointerDown = (event: PointerEvent) => {
    this.pointerDown = { x: event.clientX, y: event.clientY, time: performance.now() }
  }

  private onPointerUp = (event: PointerEvent) => {
    const dx = event.clientX - this.pointerDown.x
    const dy = event.clientY - this.pointerDown.y
    const moved = Math.hypot(dx, dy) > 6
    const dragging = this.transformControls?.dragging
    if (moved || dragging) return

    const rect = (event.target as HTMLElement).getBoundingClientRect()
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(ndc, this.activeCamera as THREE.PerspectiveCamera)
    const hits = raycaster.intersectObjects([...this.objects.values()], true)
    let found: string | null = null
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        if (node.userData.modelId) {
          found = node.userData.modelId as string
          break
        }
        node = node.parent
      }
      if (found) break
    }
    useModelStore.getState().setActive(found)
    this.events.onSelect?.(found)
  }

  // ------------------------------------------------------------------ camera ops

  frameAll(padding = 1.55) {
    const box = new THREE.Box3()
    let hasContent = false
    for (const object of this.objects.values()) {
      if (!object.visible) continue
      box.expandByObject(object)
      hasContent = true
    }
    if (!hasContent) {
      box.setFromCenterAndSize(new THREE.Vector3(0, 0.7, 0), new THREE.Vector3(2, 1.4, 2))
    }
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const radius = Math.max(size.length() * 0.5, 0.25)
    const fov = (this.perspectiveCamera.fov * Math.PI) / 180
    const distance = (radius / Math.sin(fov / 2)) * padding

    const dirVec = new THREE.Vector3(0.85, 0.55, 1).normalize()
    const cam = this.activeCamera
    cam.position.copy(center.clone().add(dirVec.multiplyScalar(distance)))
    if (cam instanceof THREE.PerspectiveCamera) {
      cam.near = Math.max(0.01, distance / 400)
      cam.far = Math.max(50, distance * 40)
      cam.updateProjectionMatrix()
    }
    this.controls.target.copy(center)

    if (cam instanceof THREE.OrthographicCamera) {
      const frustum = radius * padding
      cam.left = -frustum
      cam.right = frustum
      cam.top = frustum
      cam.bottom = -frustum
      cam.zoom = 1
      cam.updateProjectionMatrix()
    }
    this.controls.update()
    this.updateShadowFrustum(radius)
  }

  frameSelected() {
    const id = useModelStore.getState().activeId
    const object = id ? this.objects.get(id) : undefined
    if (!object) {
      this.frameAll()
      return
    }
    const box = new THREE.Box3().setFromObject(object)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    void size
    const radius = Math.max(size.length() * 0.5, 0.2)
    const fov = (this.perspectiveCamera.fov * Math.PI) / 180
    const distance = (radius / Math.sin(fov / 2)) * 1.5
    const dirVec = new THREE.Vector3(0.8, 0.5, 1).normalize()
    this.activeCamera.position.copy(center.clone().add(dirVec.multiplyScalar(distance)))
    this.controls.target.copy(center)
    this.controls.update()
  }

  private updateShadowFrustum(radius: number) {
    const cam = this.keyLight.shadow.camera
    const extent = Math.max(4, radius * 2.5)
    cam.left = -extent
    cam.right = extent
    cam.top = extent
    cam.bottom = -extent
    cam.far = Math.max(20, radius * 12)
    cam.updateProjectionMatrix()
    this.keyLight.position.set(radius * 2.4 + 2, radius * 4 + 3, radius * 1.8 + 1.6)
    this.keyLight.target.position.copy(this.controls.target)
    this.keyLight.target.updateMatrixWorld()
  }

  private updateOrthoZoom() {
    if (!(this.activeCamera instanceof THREE.OrthographicCamera)) return
    const frustum = this.orthoFrustumSize()
    this.activeCamera.left = -frustum
    this.activeCamera.right = frustum
    this.activeCamera.top = frustum
    this.activeCamera.bottom = -frustum
    this.activeCamera.updateProjectionMatrix()
  }

  resetView() {
    this.controls.target.set(0, 0.7, 0)
    this.perspectiveCamera.position.set(2.2, 1.8, 3.2)
    this.orthographicCamera.position.set(2.2, 1.8, 3.2)
    this.frameAll()
  }

  // ------------------------------------------------------------------- helpers

  captureThumbnail(size = 320): string | null {
    if (!this.renderer) return null
    this.renderer.render(this.scene, this.activeCamera)
    const source = this.renderer.domElement
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const scale = Math.max(size / source.width, size / source.height)
    const w = source.width * scale
    const h = source.height * scale
    ctx.fillStyle = '#0b0f16'
    ctx.fillRect(0, 0, size, size)
    ctx.drawImage(source, (size - w) / 2, (size - h) / 2, w, h)
    return canvas.toDataURL('image/jpeg', 0.82)
  }

  setThumbnail(id: string) {
    const url = this.captureThumbnail()
    if (url) this.thumbnails.set(id, url)
    return url
  }

  getThumbnail(id: string) {
    return this.thumbnails.get(id)
  }

  snapshot(): string | null {
    if (!this.renderer) return null
    this.renderer.render(this.scene, this.activeCamera)
    return this.renderer.domElement.toDataURL('image/png')
  }

  private resize() {
    if (!this.renderer || !this.container) return
    const { clientWidth, clientHeight } = this.container
    const w = Math.max(1, clientWidth)
    const h = Math.max(1, clientHeight)
    this.renderer.setSize(w, h, false)
    const aspect = w / h
    this.perspectiveCamera.aspect = aspect
    this.perspectiveCamera.updateProjectionMatrix()
    if (this.activeCamera instanceof THREE.OrthographicCamera) {
      const frustum = this.orthoFrustumSize()
      this.activeCamera.left = -frustum * aspect
      this.activeCamera.right = frustum * aspect
      this.activeCamera.top = frustum
      this.activeCamera.bottom = -frustum
      this.activeCamera.updateProjectionMatrix()
    }
  }

  /** Stop the render loop (used while an immersive AR session owns the GPU). */
  pause() {
    this.renderer?.setAnimationLoop(null)
    this.loopRunning = false
  }

  /**
   * Restarts the viewer loop. Idempotent: calling it twice never produces two
   * loops, which is one of the ways the old build ended up with a black canvas.
   */
  resume() {
    if (!this.renderer) return
    if (this.renderer.xr.isPresenting) return
    if (this.loopRunning) {
      this.renderer.setAnimationLoop(this.animate)
      return
    }
    this.lastFrameTime = performance.now()
    this.renderer.setAnimationLoop(this.animate)
    this.loopRunning = true
    // A frame right away so the canvas is never blank between modes.
    this.renderOnce()
  }

  get loopIsRunning() {
    return this.loopRunning
  }

  private animate = () => {
    if (this.contextLost) return
    const now = performance.now()
    const delta = Math.min((now - this.lastFrameTime) / 1000, 0.1)
    this.lastFrameTime = now
    if (this.mixer) this.mixer.update(delta)
    this.controls.update()
    this.renderer.render(this.scene, this.activeCamera)
  }

  dispose() {
    this.renderer?.setAnimationLoop(null)
    for (const unsub of this.unsubscribe) unsub()
    this.unsubscribe = []
    this.resizeObserver?.disconnect()
    const canvas = this.renderer?.domElement
    canvas?.removeEventListener('pointerdown', this.onPointerDown)
    canvas?.removeEventListener('pointerup', this.onPointerUp)
    canvas?.removeEventListener('webglcontextlost', this.onContextLost)
    canvas?.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.transformControls?.dispose()
    this.controls?.dispose()
    for (const object of this.objects.values()) disposeObject(object)
    this.objects.clear()
    this.envMap?.dispose()
    this.gradient?.dispose()
    this.renderer?.dispose()
    this.initialized = false
  }
}

export const sceneManager = new SceneManager()
