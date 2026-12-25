package handler

import (
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

const maxPlanTables = 500

type SeatingPlanHandler struct {
	q *queries.Queries
}

func NewSeatingPlanHandler(q *queries.Queries) *SeatingPlanHandler {
	return &SeatingPlanHandler{q: q}
}

// seatingPlanResponse emits Layout as raw JSON, see floorPlanResponse.
type seatingPlanResponse struct {
	ID        any             `json:"id"`
	Name      string          `json:"name"`
	Layout    json.RawMessage `json:"layout"`
	Version   int32           `json:"version"`
	CreatedAt any             `json:"created_at"`
	UpdatedAt any             `json:"updated_at"`
}

func toSeatingPlanResponse(p queries.SeatingPlan) seatingPlanResponse {
	return seatingPlanResponse{
		ID:        p.ID,
		Name:      p.Name,
		Layout:    json.RawMessage(p.Layout),
		Version:   p.Version,
		CreatedAt: p.CreatedAt,
		UpdatedAt: p.UpdatedAt,
	}
}

type seatingPlanRequest struct {
	Name    string          `json:"name"`
	Layout  json.RawMessage `json:"layout"`
	Version int32           `json:"version"`
}

func planNameValid(name string) bool {
	n := utf8.RuneCountInString(name)
	return n >= 1 && n <= 255
}

// planLayoutValid checks the parts of the layout that events rely on.
func planLayoutValid(raw json.RawMessage) bool {
	var layout struct {
		Tables []struct {
			ID    string `json:"id"`
			Label string `json:"label"`
			Edges map[string]struct {
				SeatCount int `json:"seatCount"`
			} `json:"edges"`
		} `json:"tables"`
		Music *struct {
			Width  float64 `json:"width"`
			Height float64 `json:"height"`
		} `json:"music"`
	}
	if err := json.Unmarshal(raw, &layout); err != nil || layout.Tables == nil {
		return false
	}
	if len(layout.Tables) > maxPlanTables {
		return false
	}
	if m := layout.Music; m != nil && (m.Width < 50 || m.Width > 2000 || m.Height < 50 || m.Height > 2000) {
		return false
	}
	ids := make(map[string]struct{}, len(layout.Tables))
	for _, t := range layout.Tables {
		if _, dup := ids[t.ID]; dup || t.ID == "" || t.Label == "" {
			return false
		}
		ids[t.ID] = struct{}{}
		for _, edge := range []string{"top", "right", "bottom", "left"} {
			e, ok := t.Edges[edge]
			if !ok || e.SeatCount < 0 || e.SeatCount > 20 {
				return false
			}
		}
	}
	return true
}

func planError(c *fiber.Ctx, status int, code, message string) error {
	return c.Status(status).JSON(fiber.Map{"error": message, "code": code})
}

func (h *SeatingPlanHandler) List(c *fiber.Ctx) error {
	plans, err := h.q.ListSeatingPlans(c.Context())
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Bestuhlungspläne konnten nicht geladen werden")
	}
	resp := make([]seatingPlanResponse, len(plans))
	for i, p := range plans {
		resp[i] = toSeatingPlanResponse(p)
	}
	return c.JSON(resp)
}

func (h *SeatingPlanHandler) Get(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Bestuhlungsplan-ID")
	}
	plan, err := h.q.GetSeatingPlan(c.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		return planError(c, fiber.StatusNotFound, "NOT_FOUND", "Bestuhlungsplan nicht gefunden")
	}
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Bestuhlungsplan konnte nicht geladen werden")
	}
	return c.JSON(toSeatingPlanResponse(plan))
}

func (h *SeatingPlanHandler) Create(c *fiber.Ctx) error {
	var req seatingPlanRequest
	if err := c.BodyParser(&req); err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Anfrage")
	}
	name := strings.TrimSpace(req.Name)
	if !planNameValid(name) {
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR", "Der Name muss 1 bis 255 Zeichen lang sein")
	}
	plan, err := h.q.CreateSeatingPlan(c.Context(), name)
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Bestuhlungsplan konnte nicht erstellt werden")
	}
	return c.Status(fiber.StatusCreated).JSON(toSeatingPlanResponse(plan))
}

func (h *SeatingPlanHandler) Update(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Bestuhlungsplan-ID")
	}
	var req seatingPlanRequest
	if err := c.BodyParser(&req); err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Anfrage")
	}
	name := strings.TrimSpace(req.Name)
	if !planNameValid(name) {
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR", "Der Name muss 1 bis 255 Zeichen lang sein")
	}
	if !planLayoutValid(req.Layout) {
		return planError(c, fiber.StatusBadRequest, "VALIDATION_ERROR", "Ungültiger Tischplan")
	}

	plan, err := h.q.UpdateSeatingPlan(c.Context(), queries.UpdateSeatingPlanParams{
		ID:      id,
		Name:    name,
		Layout:  []byte(req.Layout),
		Version: req.Version,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		// Either the plan is gone or someone else saved it in the meantime
		if _, err := h.q.GetSeatingPlan(c.Context(), id); err != nil {
			return planError(c, fiber.StatusNotFound, "NOT_FOUND", "Bestuhlungsplan nicht gefunden")
		}
		return planError(c, fiber.StatusConflict, "VERSION_CONFLICT", "Der Bestuhlungsplan wurde von einem anderen Benutzer geändert")
	}
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Bestuhlungsplan konnte nicht gespeichert werden")
	}
	return c.JSON(toSeatingPlanResponse(plan))
}

func (h *SeatingPlanHandler) Delete(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Bestuhlungsplan-ID")
	}
	rows, err := h.q.DeleteSeatingPlan(c.Context(), id)
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Bestuhlungsplan konnte nicht gelöscht werden")
	}
	if rows == 0 {
		return planError(c, fiber.StatusNotFound, "NOT_FOUND", "Bestuhlungsplan nicht gefunden")
	}
	return c.SendStatus(fiber.StatusNoContent)
}
