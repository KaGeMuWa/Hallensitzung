import type { FloorPlanTable, Settings } from "@/lib/types"
import { computeSeatsForTable } from "@/lib/floorplan"
import { CHAIR_GAP } from "@/lib/floorplan/plan"

interface TableShapeProps {
  table: FloorPlanTable
  settings: Settings
  selected?: boolean
  problem?: boolean
}

/** A logical table (two physical tables) with its chairs, drawn to scale in centimetres. */
export function TableShape({ table, settings, selected, problem }: TableShapeProps) {
  const { chair_length: chairLength, chair_width: chairWidth } = settings
  // Not the primary color: it is red as well and would look like a problem
  const color = problem ? "var(--destructive)" : selected ? "var(--foreground)" : "var(--muted-foreground)"
  const { x, y, width, height, rotation } = table
  const endToEnd = settings.table_arrangement === "end_to_end"

  return (
    <>
      {computeSeatsForTable(table, chairLength / 2 + CHAIR_GAP).map((seat) => {
        const turned = seat.edge === "left" || seat.edge === "right" ? 90 : 0
        return (
          <g key={seat.id}>
            <rect
              x={seat.x - chairWidth / 2 + 2}
              y={seat.y - chairLength / 2}
              width={chairWidth - 4}
              height={chairLength}
              rx={8}
              transform={`rotate(${rotation + turned} ${seat.x} ${seat.y})`}
              fill="var(--background)"
              stroke={color}
              strokeWidth={2}
            />
            <text
              x={seat.x}
              y={seat.y}
              fontSize={24}
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--foreground)"
              pointerEvents="none"
            >
              {seat.label}
            </text>
          </g>
        )
      })}
      <rect
        x={x - width / 2}
        y={y - height / 2}
        width={width}
        height={height}
        transform={`rotate(${rotation} ${x} ${y})`}
        fill={selected ? color : "var(--secondary)"}
        stroke={color}
        strokeWidth={selected ? 8 : 4}
      />
      {/* Joint between the two physical tables */}
      <line
        x1={endToEnd ? x : x - width / 2}
        x2={endToEnd ? x : x + width / 2}
        y1={endToEnd ? y - height / 2 : y}
        y2={endToEnd ? y + height / 2 : y}
        transform={`rotate(${rotation} ${x} ${y})`}
        stroke={selected ? "var(--background)" : color}
        strokeWidth={4}
      />
      <text
        x={x}
        y={y}
        fontSize={28}
        textAnchor="middle"
        dominantBaseline="central"
        transform={`rotate(${rotation % 180 === 90 ? -90 : 0} ${x} ${y})`}
        fill={selected ? "var(--background)" : "var(--foreground)"}
        stroke={selected ? color : "var(--secondary)"}
        strokeWidth={8}
        paintOrder="stroke"
        pointerEvents="none"
      >
        {table.label}
      </text>
    </>
  )
}
