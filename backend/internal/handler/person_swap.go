package handler

import (
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

type swapRequest struct {
	PersonAID string `json:"person_a_id"`
	PersonBID string `json:"person_b_id"`
}

// Swap exchanges the seats of two guests.
func (h *PersonHandler) Swap(c *fiber.Ctx) error {
	return h.takeSeat(c, true)
}

// Replace gives guest A the seat of guest B, who is left without a seat.
func (h *PersonHandler) Replace(c *fiber.Ctx) error {
	return h.takeSeat(c, false)
}

// takeSeat moves guest A to the seat of guest B. B gets the former seat of A if
// swap is set and is parked otherwise. It responds with both guests, A first.
func (h *PersonHandler) takeSeat(c *fiber.Ctx, swap bool) error {
	var req swapRequest
	if err := c.BodyParser(&req); err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Anfrage")
	}
	idA, errA := parseUUID(req.PersonAID)
	idB, errB := parseUUID(req.PersonBID)
	if errA != nil || errB != nil || idA == idB {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Gast-ID")
	}

	internalError := func() error {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Plätze konnten nicht geändert werden")
	}
	tx, err := h.pool.Begin(c.Context())
	if err != nil {
		return internalError()
	}
	defer tx.Rollback(c.Context())
	q := h.q.WithTx(tx)

	ids := []pgtype.UUID{idA, idB}
	persons, err := q.LockPersons(c.Context(), ids)
	if err != nil {
		return internalError()
	}
	if len(persons) != 2 {
		return planError(c, fiber.StatusNotFound, "NOT_FOUND", "Gast nicht gefunden")
	}
	a, b := persons[0], persons[1]
	if a.ID != idA {
		a, b = b, a
	}
	if a.EventID != b.EventID {
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR", "Gäste müssen zur selben Veranstaltung gehören")
	}
	// Someone else may have moved the guests in the meantime
	if !isSeated(b) || (swap && !isSeated(a)) {
		return planError(c, fiber.StatusConflict, "CONFLICT", "Die Platzierung hat sich inzwischen geändert")
	}

	if !maySwitchSeats(a, b, swap) {
		return fixedSeatError(c)
	}

	// Free both seats first, a seat must never be taken twice
	if err := q.BulkParkPersons(c.Context(), ids); err != nil {
		return internalError()
	}
	newA, err := q.AssignSeat(c.Context(), queries.AssignSeatParams{ID: idA, TableRef: b.TableRef, SeatRef: b.SeatRef})
	if err != nil {
		return internalError()
	}
	var newB queries.Person
	if swap {
		newB, err = q.AssignSeat(c.Context(), queries.AssignSeatParams{ID: idB, TableRef: a.TableRef, SeatRef: a.SeatRef})
	} else {
		newB, err = q.GetPerson(c.Context(), idB)
	}
	if err != nil {
		return internalError()
	}
	if err := tx.Commit(c.Context()); err != nil {
		return internalError()
	}

	h.sse.Broadcast(uuidToString(a.EventID), "seats_swapped", fiber.Map{
		"person_a_id": req.PersonAID,
		"person_b_id": req.PersonBID,
	})
	return c.JSON([]queries.Person{newA, newB})
}

// maySwitchSeats tells whether a may take the seat of b. Guests of honor only
// swap seats among each other, nobody can take their seat away.
func maySwitchSeats(a, b queries.Person, swap bool) bool {
	if swap {
		return a.Honorary == b.Honorary
	}
	return !b.Honorary && !hasFixedSeat(a)
}

// hasFixedSeat reports whether a guest of honor already has a seat. To move the
// guest elsewhere, the seat has to be given up first.
func hasFixedSeat(p queries.Person) bool {
	return p.Honorary && isSeated(p)
}

func fixedSeatError(c *fiber.Ctx) error {
	return planError(c, fiber.StatusConflict, "FIXED_SEAT",
		"Ehrengäste haben feste Plätze und können nur untereinander tauschen")
}

func isSeated(p queries.Person) bool {
	return p.TableRef != nil && p.SeatRef != nil
}
