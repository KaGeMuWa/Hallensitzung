package handler

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

// maxGroupSize is the most guests that can be created at once, see
// MAX_GROUP_SIZE in frontend/src/lib/floorplan/guest-input.ts.
const maxGroupSize = 50

type createGroupRequest struct {
	Name        string  `json:"name"`
	Count       int     `json:"count"`
	BookedTable *string `json:"booked_table"`
	Honorary    bool    `json:"honorary"`
}

// CreateGroup creates several guests with the same name, numbered "Müller 1",
// "Müller 2" and so on.
func (h *PersonHandler) CreateGroup(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("eventId"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Veranstaltungs-ID")
	}
	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}

	var req createGroupRequest
	if err := c.BodyParser(&req); err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Anfrage")
	}
	name := strings.TrimSpace(req.Name)
	// Leaves room for the number within the 80 characters of a name
	if len(name) < 2 || len(name) > 75 {
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR", "Name muss zwischen 2 und 75 Zeichen lang sein")
	}
	if req.Count < 1 || req.Count > maxGroupSize {
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR",
			fmt.Sprintf("Es können 1 bis %d Gäste auf einmal angelegt werden", maxGroupSize))
	}

	tx, err := h.pool.Begin(c.Context())
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Interner Fehler")
	}
	defer tx.Rollback(c.Context())
	qtx := h.q.WithTx(tx)

	existing, err := qtx.ListPersonsByEvent(c.Context(), eventID)
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Gäste konnten nicht geladen werden")
	}
	names := make([]string, len(existing))
	for i, p := range existing {
		names[i] = p.Name
	}
	last := lastGuestNumber(names, name)

	created := make([]queries.Person, 0, req.Count)
	for i := range req.Count {
		person, err := qtx.CreatePerson(c.Context(), queries.CreatePersonParams{
			EventID:     eventID,
			Name:        fmt.Sprintf("%s %d", name, last+1+i),
			Parked:      true,
			BookedTable: formatTableName(req.BookedTable),
			Honorary:    req.Honorary,
		})
		if err != nil {
			return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Gäste konnten nicht erstellt werden")
		}
		created = append(created, person)
	}
	if err := tx.Commit(c.Context()); err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Interner Fehler")
	}

	for _, person := range created {
		h.sse.Broadcast(uuidToString(eventID), "person_created", person)
	}
	return c.Status(fiber.StatusCreated).JSON(created)
}

// lastGuestNumber returns the highest number used after the name so far, or 0.
// A second group of the same name continues from there, so names stay unique.
func lastGuestNumber(existing []string, name string) int {
	last := 0
	for _, e := range existing {
		i := strings.LastIndexByte(e, ' ')
		if i < 0 || !strings.EqualFold(e[:i], name) {
			continue
		}
		if n, err := strconv.Atoi(e[i+1:]); err == nil && n < 10000 {
			last = max(last, n)
		}
	}
	return last
}
