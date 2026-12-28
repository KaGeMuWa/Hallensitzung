import type { Point } from "@/lib/floorplan/hall"

export interface Box {
  width: number
  height: number
  angle: number
}

/** Turn a box so that text in it can be read: upright, or tilted by less than 90 degrees. */
export function readable(width: number, height: number, rotation: number): Box {
  const angle = ((rotation % 180) + 180) % 180
  if (angle === 90) return { width: height, height: width, angle: 0 }
  return { width, height, angle: angle > 90 ? angle - 180 : angle }
}

/** Position of a box around its center, in pixels. */
export function boxStyle(center: Point, box: Box, scale: number): React.CSSProperties {
  return {
    left: (center.x - box.width / 2) * scale,
    top: (center.y - box.height / 2) * scale,
    width: box.width * scale,
    height: box.height * scale,
    transform: box.angle ? `rotate(${box.angle}deg)` : undefined,
  }
}

/** First name, or the initials if there is little space. Numbered guests keep their number. */
export function GuestLabel({ name, width, height }: { name: string; width: number; height: number }) {
  const words = name.trim().split(/\s+/)
  const last = words.length > 1 ? words[words.length - 1] : ""
  const number = /^\d+$/.test(last) ? last : ""

  if (width >= 34 && height >= 26) {
    return (
      <span
        className="flex max-w-full flex-col items-center px-px leading-tight"
        style={{ fontSize: Math.min(13, Math.max(10, width * 0.24)) }}
      >
        <span className="max-w-full truncate">{words[0]}</span>
        {last && <span className="max-w-full truncate tabular-nums">{last}</span>}
      </span>
    )
  }

  const text = words[0].charAt(0).toUpperCase() + (number || last.charAt(0).toUpperCase())
  return (
    <span
      className="leading-none tabular-nums"
      style={{ fontSize: Math.min(12, height * 0.8, (width * 1.35) / Math.max(2, text.length)) }}
    >
      {text}
    </span>
  )
}
