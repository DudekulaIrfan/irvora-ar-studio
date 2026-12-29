import type { ModelFormat, Unit } from '../types'

export interface SampleModelDefinition {
  id: string
  name: string
  description: string
  url: string
  usdzUrl?: string
  format: ModelFormat
  unit: Unit
  /** Real-world height in meters, used as a sensible 1:1 calibration default. */
  realHeight: number
  tag: string
}

/**
 * Demo assets served from the app origin (so they also work with Google Scene
 * Viewer / Apple Quick Look, which require a publicly reachable model URL).
 */
export const SAMPLE_MODELS: SampleModelDefinition[] = [
  {
    id: 'astronaut',
    name: 'Astronaut',
    description: 'Skinned GLB with an embedded animation + matching USDZ for iOS Quick Look.',
    url: '/models/Astronaut.glb',
    usdzUrl: '/models/Astronaut.usdz',
    format: 'GLB',
    unit: 'm',
    realHeight: 1.8,
    tag: 'Animated · AR-ready',
  },
  {
    id: 'coffee-cart',
    name: 'Coffee Rig',
    description: 'KTX2-compressed, 332k-triangle prop — exercises the compressed-texture pipeline.',
    url: '/models/CoffeeCart.glb',
    format: 'GLB',
    unit: 'm',
    realHeight: 1.6,
    tag: 'Interior',
  },
  {
    id: 'horse',
    name: 'Horse',
    description: 'Animated low-poly character, a good stress test for the placement flow.',
    url: '/models/Horse.glb',
    format: 'GLB',
    unit: 'm',
    realHeight: 1.7,
    tag: 'Animated',
  },
  {
    id: 'flamingo',
    name: 'Flamingo',
    description: 'Tiny animated bird — handy for testing pinch-scale gestures.',
    url: '/models/Flamingo.glb',
    format: 'GLB',
    unit: 'm',
    realHeight: 0.9,
    tag: 'Animated',
  },
  {
    id: 'shishkebab',
    name: 'Shish Kebab',
    description: 'High-detail textured scan, great for material / texture checking.',
    url: '/models/Shishkebab.glb',
    format: 'GLB',
    unit: 'm',
    realHeight: 0.35,
    tag: 'Textured',
  },
]
