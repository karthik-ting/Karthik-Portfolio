"use client"

import { useRef } from "react"
import { gsap, useGSAP, MOTION_OK } from "@/lib/gsap"

type RibbonSceneProps = {
  className?: string
  /** Run the built-in scroll-triggered draw-in. Disable when a parent choreographs it. */
  entrance?: boolean
}

/** Cross-section strokes around the loop. */
const SECTIONS = 168
/**
 * Half-twists along the loop. Kept even so the band has two separate edges (one accent,
 * one bone) that spiral around each other and close without a colour seam.
 */
const HALF_TWISTS = 2
const RADIUS = 1
const WAVE = 0.28
const HALF_WIDTH = 0.32
const FOCAL = 5
const TAU = Math.PI * 2

type Vec3 = [number, number, number]

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

/** Saddle-shaped centreline with a moving frame (tangent, normal, binormal), computed once. */
const FRAME = Array.from({ length: SECTIONS }, (_, i) => {
  const t = (i / SECTIONS) * TAU
  const c: Vec3 = [RADIUS * Math.cos(t), WAVE * Math.sin(2 * t), RADIUS * Math.sin(t)]
  const T = norm([-RADIUS * Math.sin(t), 2 * WAVE * Math.cos(2 * t), RADIUS * Math.cos(t)])
  const N = norm([-T[2], 0, T[0]])
  const B = cross(N, T)
  return { t, c, T, N, B }
})

type Stroke = { z: number; x1: number; y1: number; x2: number; y2: number; tone: number; kind: 0 | 1 | 2 }

/**
 * Sculptural twisted ribbon drawn with hairline strokes on a canvas.
 * Shading is done with solid palette tones (no gradients, no alpha): each stroke picks a
 * tone from how squarely it faces the viewer and how near it is.
 *
 * Motion: a slow continuous turn, a twist that rolls through the band, a gentle pointer tilt,
 * and `--ribbon-progress` (0–1, set by a parent scroll timeline) that adds extra roll.
 */
export function RibbonScene({ className = "", entrance = true }: RibbonSceneProps) {
  const root = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useGSAP(
    () => {
      const el = root.current!
      const canvas = canvasRef.current!
      const ctx = canvas.getContext("2d")
      if (!ctx) return

      const css = getComputedStyle(document.documentElement)
      const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
      // Dark → light: depth/lighting ramp built only from theme tokens.
      const tones = [
        read("--ref-dim", "#3b3a36"),
        read("--border-strong", "#4b4a48"),
        read("--ref-mute", "#8c8a84"),
        read("--ref-bone-2", "#c9c6be"),
        read("--ref-bone", "#eceae4"),
      ]
      const accent = read("--ref-red", "#ff4f2b")

      const state = { time: 0, reveal: entrance ? 0 : 1, px: 0, py: 0, tx: 0, ty: 0 }
      const strokes: Stroke[] = Array.from({ length: SECTIONS * 3 }, () => ({
        z: 0, x1: 0, y1: 0, x2: 0, y2: 0, tone: 0, kind: 0,
      }))
      const a: Vec3[] = FRAME.map(() => [0, 0, 0])
      const b: Vec3[] = FRAME.map(() => [0, 0, 0])
      const nz: number[] = FRAME.map(() => 0)

      let size = 0
      let dpr = 1

      const resize = () => {
        size = el.clientWidth
        dpr = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.round(size * dpr)
        canvas.height = Math.round(size * dpr)
      }

      const render = () => {
        if (!size) return
        const progress = parseFloat(el.style.getPropertyValue("--ribbon-progress")) || 0
        const phase = state.time * 0.35 + progress * Math.PI * 1.5
        const ry = state.time * 0.12 + state.px * 0.45 + progress * 0.9
        const rx = 0.42 + state.py * 0.22
        const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx)
        const rot = (v: Vec3, out: Vec3) => {
          const x1 = v[0] * cy + v[2] * sy
          const z1 = -v[0] * sy + v[2] * cy
          out[0] = x1
          out[1] = v[1] * cx - z1 * sx
          out[2] = v[1] * sx + z1 * cx
        }

        const tmp: Vec3 = [0, 0, 0]
        const n: Vec3 = [0, 0, 0]
        for (let i = 0; i < SECTIONS; i++) {
          const { t, c, T, N, B } = FRAME[i]
          const phi = (HALF_TWISTS * t) / 2 + phase
          const cp = Math.cos(phi), sp = Math.sin(phi)
          const d: Vec3 = [cp * N[0] + sp * B[0], cp * N[1] + sp * B[1], cp * N[2] + sp * B[2]]
          tmp[0] = c[0] + HALF_WIDTH * d[0]; tmp[1] = c[1] + HALF_WIDTH * d[1]; tmp[2] = c[2] + HALF_WIDTH * d[2]
          rot(tmp, a[i])
          tmp[0] = c[0] - HALF_WIDTH * d[0]; tmp[1] = c[1] - HALF_WIDTH * d[1]; tmp[2] = c[2] - HALF_WIDTH * d[2]
          rot(tmp, b[i])
          rot(cross(T, d), n)
          nz[i] = Math.abs(n[2])
        }

        const unit = size * 0.3
        const half = size / 2
        const px = (v: Vec3) => half + (v[0] * FOCAL * unit) / (FOCAL - v[2])
        const py = (v: Vec3) => half - (v[1] * FOCAL * unit) / (FOCAL - v[2])
        const toneOf = (facing: number, z: number) => {
          const near = Math.min(1, Math.max(0, (z + 1.4) / 2.8))
          return Math.min(tones.length - 1, Math.floor((0.62 * facing + 0.38 * near) * tones.length))
        }

        const visible = Math.floor(state.reveal * SECTIONS)
        let count = 0
        for (let i = 0; i < visible; i++) {
          const j = (i + 1) % SECTIONS
          const z = (a[i][2] + b[i][2]) / 2
          // Cross-section hairline
          let s = strokes[count++]
          s.kind = 0; s.z = z; s.tone = toneOf(nz[i], z)
          s.x1 = px(a[i]); s.y1 = py(a[i]); s.x2 = px(b[i]); s.y2 = py(b[i])
          if (i + 1 >= visible && state.reveal < 1) continue
          // Accent edge
          s = strokes[count++]
          s.kind = 1; s.z = (a[i][2] + a[j][2]) / 2; s.tone = 0
          s.x1 = px(a[i]); s.y1 = py(a[i]); s.x2 = px(a[j]); s.y2 = py(a[j])
          // Bone edge
          s = strokes[count++]
          s.kind = 2; s.z = (b[i][2] + b[j][2]) / 2; s.tone = toneOf(nz[i], s.z)
          s.x1 = px(b[i]); s.y1 = py(b[i]); s.x2 = px(b[j]); s.y2 = py(b[j])
        }

        const list = strokes.slice(0, count).sort((p, q) => p.z - q.z)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, size, size)
        ctx.lineCap = "round"
        for (const s of list) {
          ctx.strokeStyle = s.kind === 1 ? accent : tones[s.tone]
          ctx.lineWidth = s.kind === 0 ? 1 : s.kind === 1 ? 2.25 : 1.5
          ctx.beginPath()
          ctx.moveTo(s.x1, s.y1)
          ctx.lineTo(s.x2, s.y2)
          ctx.stroke()
        }
      }

      resize()
      const ro = new ResizeObserver(() => {
        resize()
        render()
      })
      ro.observe(el)

      const mm = gsap.matchMedia()

      mm.add(MOTION_OK, () => {
        const tick = (_: number, delta: number) => {
          state.time += Math.min(delta, 50) / 1000
          state.px += (state.tx - state.px) * 0.05
          state.py += (state.ty - state.py) * 0.05
          render()
        }

        const onMove = (e: PointerEvent) => {
          const r = el.getBoundingClientRect()
          state.tx = gsap.utils.clamp(-1, 1, (e.clientX - (r.left + r.width / 2)) / r.width)
          state.ty = gsap.utils.clamp(-1, 1, (e.clientY - (r.top + r.height / 2)) / r.height)
        }
        window.addEventListener("pointermove", onMove, { passive: true })

        // Only spend frames while the ribbon is on screen.
        let running = false
        const io = new IntersectionObserver(([entry]) => {
          if (entry.isIntersecting && !running) gsap.ticker.add(tick)
          if (!entry.isIntersecting && running) gsap.ticker.remove(tick)
          running = entry.isIntersecting
        })
        io.observe(el)

        if (entrance) {
          gsap.to(state, {
            reveal: 1,
            duration: 2.2,
            ease: "power3.inOut",
            scrollTrigger: { trigger: el, start: "top 80%", once: true },
          })
        }

        return () => {
          io.disconnect()
          gsap.ticker.remove(tick)
          window.removeEventListener("pointermove", onMove)
        }
      })

      // Reduced motion: one complete, static frame.
      mm.add("(prefers-reduced-motion: reduce)", () => {
        state.reveal = 1
        state.time = 2.4
        render()
      })

      return () => ro.disconnect()
    },
    { scope: root, dependencies: [entrance] },
  )

  return (
    <div ref={root} className={`ribbon ${className}`} aria-hidden="true">
      <canvas ref={canvasRef} className="ribbon__canvas" />
    </div>
  )
}
