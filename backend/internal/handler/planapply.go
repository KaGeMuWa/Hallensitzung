package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

var (
	errPlanNotFound = errors.New("seating plan not found")
	errPlanEmpty    = errors.New("seating plan has no tables")
)

// layoutTable holds the parts of a table that seats depend on.
type layoutTable struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Edges map[string]struct {
		SeatCount int `json:"seatCount"`
	} `json:"edges"`
}

func parseTables(layout []byte) ([]layoutTable, error) {
	var l struct {
		Tables []layoutTable `json:"tables"`
	}
	err := json.Unmarshal(layout, &l)
	return l.Tables, err
}

// seatNumbers maps the seat refs of a table to the numbers people see.
// Keep in sync with seatNumber in frontend/src/lib/floorplan/compute-seats.ts.
func (t layoutTable) seatNumbers() map[string]int {
	top, right := t.Edges["top"].SeatCount, t.Edges["right"].SeatCount
	bottom, left := t.Edges["bottom"].SeatCount, t.Edges["left"].SeatCount
	highest := max(2*top-1, 2*bottom, 0)

	numbers := make(map[string]int, top+right+bottom+left)
	add := func(edge string, count int, number func(i int) int) {
		for i := range count {
			numbers[fmt.Sprintf("%s-%d", edge, i)] = number(i)
		}
	}
	add("top", top, func(i int) int { return 2*(top-1-i) + 1 })
	add("bottom", bottom, func(i int) int { return 2 * (i + 1) })
	add("right", right, func(i int) int { return highest + 1 + i })
	add("left", left, func(i int) int { return highest + right + 1 + i })
	return numbers
}

type seatKey struct{ table, seat string }

// mapSeats finds for each old seat the one with the same table name and seat
// number in the new plan. Seats without a counterpart are missing in the result.
func mapSeats(oldTables, newTables []layoutTable) map[seatKey]seatKey {
	byID := make(map[string]layoutTable, len(newTables))
	byLabel := make(map[string]layoutTable, len(newTables))
	for _, t := range newTables {
		byID[t.ID] = t
		if _, taken := byLabel[t.Label]; !taken {
			byLabel[t.Label] = t
		}
	}

	// The same table wins over one that merely has the same name
	target := make(map[string]layoutTable, len(oldTables))
	claimed := make(map[string]bool, len(newTables))
	for _, t := range oldTables {
		if n, ok := byID[t.ID]; ok {
			target[t.ID] = n
			claimed[n.ID] = true
		}
	}
	for _, t := range oldTables {
		if _, done := target[t.ID]; done {
			continue
		}
		if n, ok := byLabel[t.Label]; ok && !claimed[n.ID] {
			target[t.ID] = n
			claimed[n.ID] = true
		}
	}

	seats := make(map[seatKey]seatKey)
	for _, old := range oldTables {
		n, ok := target[old.ID]
		if !ok {
			continue
		}
		refs := make(map[int]string)
		for ref, number := range n.seatNumbers() {
			refs[number] = ref
		}
		for ref, number := range old.seatNumbers() {
			if newRef, ok := refs[number]; ok {
				seats[seatKey{old.ID, ref}] = seatKey{n.ID, newRef}
			}
		}
	}
	return seats
}

// eventLayout copies the layout of a seating plan with the current sizes from
// the settings. A table consists of two physical tables, see unitSize in
// frontend/src/lib/floorplan/plan.ts.
func eventLayout(planLayout []byte, s queries.Setting) ([]byte, error) {
	var layout map[string]any
	if err := json.Unmarshal(planLayout, &layout); err != nil {
		return nil, err
	}
	width, height := 2*s.TableLength, s.TableWidth
	if s.TableArrangement == "side_by_side" {
		width, height = s.TableLength, 2*s.TableWidth
	}
	tables, _ := layout["tables"].([]any)
	for _, t := range tables {
		if table, ok := t.(map[string]any); ok {
			table["width"], table["height"] = width, height
		}
	}
	layout["width"], layout["height"] = s.HallLength, s.HallWidth
	return json.Marshal(layout)
}

// applySeatingPlan replaces the tables of an event by those of a seating plan.
// Guests keep their table and seat number if the plan has them, the others are
// parked; their number is returned. It must run inside a transaction.
func applySeatingPlan(ctx context.Context, q *queries.Queries, eventID, planID pgtype.UUID) (queries.FloorPlan, int, error) {
	var none queries.FloorPlan

	plan, err := q.GetSeatingPlan(ctx, planID)
	if errors.Is(err, pgx.ErrNoRows) {
		return none, 0, errPlanNotFound
	}
	if err != nil {
		return none, 0, err
	}
	newTables, err := parseTables(plan.Layout)
	if err != nil {
		return none, 0, err
	}
	if len(newTables) == 0 {
		return none, 0, errPlanEmpty
	}
	settings, err := q.GetSettings(ctx)
	if err != nil {
		return none, 0, err
	}
	return copyPlanToEvent(ctx, q, eventID, plan, newTables, settings)
}

// updateEventsOfPlan gives all upcoming events that use a seating plan its
// current tables. Past events keep the tables they took place with. It returns
// the new floor plans and the number of guests who lost their seat. It must run
// inside a transaction.
func updateEventsOfPlan(ctx context.Context, q *queries.Queries, plan queries.SeatingPlan) ([]queries.FloorPlan, int, error) {
	eventIDs, err := q.ListUpcomingEventsWithSeatingPlan(ctx, plan.ID)
	if err != nil || len(eventIDs) == 0 {
		return nil, 0, err
	}
	tables, err := parseTables(plan.Layout)
	if err != nil {
		return nil, 0, err
	}
	settings, err := q.GetSettings(ctx)
	if err != nil {
		return nil, 0, err
	}
	floorPlans := make([]queries.FloorPlan, 0, len(eventIDs))
	total := 0
	for _, eventID := range eventIDs {
		floorPlan, unseated, err := copyPlanToEvent(ctx, q, eventID, plan, tables, settings)
		if err != nil {
			return nil, 0, err
		}
		floorPlans = append(floorPlans, floorPlan)
		total += unseated
	}
	return floorPlans, total, nil
}

// copyPlanToEvent does the work for applySeatingPlan and updateEventsOfPlan.
func copyPlanToEvent(
	ctx context.Context, q *queries.Queries, eventID pgtype.UUID,
	plan queries.SeatingPlan, newTables []layoutTable, settings queries.Setting,
) (queries.FloorPlan, int, error) {
	var none queries.FloorPlan

	layout, err := eventLayout(plan.Layout, settings)
	if err != nil {
		return none, 0, err
	}

	current, err := q.LockFloorPlan(ctx, eventID)
	if err != nil {
		return none, 0, err
	}
	oldTables, err := parseTables(current.Layout)
	if err != nil {
		return none, 0, err
	}
	floorPlan, err := q.SetFloorPlan(ctx, queries.SetFloorPlanParams{
		EventID:       eventID,
		Layout:        layout,
		SeatingPlanID: plan.ID,
	})
	if err != nil {
		return none, 0, err
	}

	persons, err := q.ListPersonsByEvent(ctx, eventID)
	if err != nil {
		return none, 0, err
	}
	seats := mapSeats(oldTables, newTables)
	var changed []pgtype.UUID
	var moves []queries.AssignSeatParams
	for _, p := range persons {
		if p.TableRef == nil || p.SeatRef == nil {
			continue
		}
		from := seatKey{*p.TableRef, *p.SeatRef}
		to, ok := seats[from]
		if ok && to == from {
			continue
		}
		changed = append(changed, p.ID)
		if ok {
			moves = append(moves, queries.AssignSeatParams{ID: p.ID, TableRef: &to.table, SeatRef: &to.seat})
		}
	}
	// Clear all seats first, so that guests cannot collide while moving
	if len(changed) > 0 {
		if err := q.BulkParkPersons(ctx, changed); err != nil {
			return none, 0, err
		}
	}
	for _, move := range moves {
		if _, err := q.AssignSeat(ctx, move); err != nil {
			return none, 0, err
		}
	}
	return floorPlan, len(changed) - len(moves), nil
}
