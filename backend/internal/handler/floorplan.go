package handler

import (
	"encoding/json"
	"errors"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

type FloorPlanHandler struct {
	q    *queries.Queries
	pool *pgxpool.Pool
	sse  *SSEHandler
}

func NewFloorPlanHandler(q *queries.Queries, pool *pgxpool.Pool, sse *SSEHandler) *FloorPlanHandler {
	return &FloorPlanHandler{q: q, pool: pool, sse: sse}
}

// floorPlanResponse wraps the DB model so that Layout is emitted as raw JSON,
// not as a base64 string (which is what encoding/json does for []byte).
type floorPlanResponse struct {
	ID        any             `json:"id"`
	EventID   any             `json:"event_id"`
	Layout    json.RawMessage `json:"layout"`
	Version   int32           `json:"version"`
	CreatedAt any             `json:"created_at"`
	UpdatedAt any             `json:"updated_at"`
	// The plan the tables were copied from, if it still exists
	SeatingPlan *seatingPlanRef `json:"seating_plan"`
}

type seatingPlanRef struct {
	ID   any    `json:"id"`
	Name string `json:"name"`
}

func toFloorPlanResponse(fp queries.FloorPlan) floorPlanResponse {
	return floorPlanResponse{
		ID:        fp.ID,
		EventID:   fp.EventID,
		Layout:    json.RawMessage(fp.Layout),
		Version:   fp.Version,
		CreatedAt: fp.CreatedAt,
		UpdatedAt: fp.UpdatedAt,
	}
}

func (h *FloorPlanHandler) Get(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}

	fp, err := h.q.GetFloorPlan(c.Context(), eventID)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Tischplan nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}

	resp := toFloorPlanResponse(fp)
	if fp.SeatingPlanID.Valid {
		plan, err := h.q.GetSeatingPlan(c.Context(), fp.SeatingPlanID)
		if err != nil {
			return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Tischplan konnte nicht geladen werden")
		}
		resp.SeatingPlan = &seatingPlanRef{ID: plan.ID, Name: plan.Name}
	}
	return c.JSON(resp)
}

type setSeatingPlanRequest struct {
	SeatingPlanID string `json:"seating_plan_id"`
}

// SetSeatingPlan gives the event the tables of a seating plan. This is the only
// way to change the tables of an event, they cannot be edited individually.
func (h *FloorPlanHandler) SetSeatingPlan(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}

	var req setSeatingPlanRequest
	if err := c.BodyParser(&req); err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Anfrage")
	}
	planID, err := parseUUID(req.SeatingPlanID)
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Bestuhlungsplan-ID")
	}

	tx, err := h.pool.Begin(c.Context())
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Interner Fehler")
	}
	defer tx.Rollback(c.Context())

	fp, unseated, err := applySeatingPlan(c.Context(), h.q.WithTx(tx), eventID, planID)
	if err != nil {
		return applyPlanError(c, err)
	}
	if err := tx.Commit(c.Context()); err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Interner Fehler")
	}

	h.sse.Broadcast(uuidToString(eventID), "floorplan_updated", fiber.Map{"version": fp.Version})
	return c.JSON(fiber.Map{"unseated": unseated})
}

func applyPlanError(c *fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, errPlanNotFound):
		return planError(c, fiber.StatusNotFound, "NOT_FOUND", "Bestuhlungsplan nicht gefunden")
	case errors.Is(err, errPlanEmpty):
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR", "Der Bestuhlungsplan enthält keine Tische")
	default:
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Bestuhlungsplan konnte nicht übernommen werden")
	}
}
