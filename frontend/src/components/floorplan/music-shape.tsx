import type { FloorPlanRect } from "@/lib/types"

/** Area for the music, drawn to scale in centimetres. */
export function MusicShape({
  music,
  label,
  selected = false,
  problem = false,
}: {
  music: FloorPlanRect
  label: string
  selected?: boolean
  problem?: boolean
}) {
  const color = problem ? "var(--destructive)" : "var(--plan-music)"
  const { x, y, width, height, rotation } = music
  return (
    <>
      <rect
        x={x - width / 2}
        y={y - height / 2}
        width={width}
        height={height}
        transform={`rotate(${rotation} ${x} ${y})`}
        fill={color}
        fillOpacity={selected ? 0.45 : 0.2}
        stroke={color}
        strokeWidth={selected ? 8 : 4}
      />
      <text
        x={x}
        y={y}
        fontSize={36}
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--foreground)"
        pointerEvents="none"
      >
        {label}
      </text>
    </>
  )
}
