package handler

import (
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
	"github.com/jgotz/platzhalter/backend/internal/middleware"
)

type EventHandler struct {
	q    *queries.Queries
	pool *pgxpool.Pool
}

func NewEventHandler(q *queries.Queries, pool *pgxpool.Pool) *EventHandler {
	return &EventHandler{q: q, pool: pool}
}

type createEventRequest struct {
	Name        string  `json:"name"`
	EventDate   *string `json:"event_date"`
	Description string  `json:"description"`
	// Only used when creating an event
	SeatingPlanID *string `json:"seating_plan_id"`
}

func (h *EventHandler) Create(c *fiber.Ctx) error {
	var req createEventRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Anfrage",
			"code":  "BAD_REQUEST",
		})
	}

	if len(req.Name) == 0 || len(req.Name) > 255 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Name muss zwischen 1 und 255 Zeichen lang sein",
			"code":  "VALIDATION_ERROR",
		})
	}

	if len(req.Description) > 5000 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Beschreibung darf maximal 5000 Zeichen lang sein",
			"code":  "VALIDATION_ERROR",
		})
	}

	var eventDate pgtype.Date
	if req.EventDate != nil && *req.EventDate != "" {
		if err := eventDate.Scan(*req.EventDate); err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error": "Ungültiges Datumsformat (erwartet: JJJJ-MM-TT)",
				"code":  "VALIDATION_ERROR",
			})
		}
	}

	var planID pgtype.UUID
	if req.SeatingPlanID != nil {
		var err error
		if planID, err = parseUUID(*req.SeatingPlanID); err != nil {
			return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Bestuhlungsplan-ID")
		}
	}

	userID := middleware.GetUserID(c)

	// Create event and floor plan in a transaction
	tx, err := h.pool.Begin(c.Context())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Interner Fehler",
			"code":  "INTERNAL_ERROR",
		})
	}
	defer tx.Rollback(c.Context())

	qtx := h.q.WithTx(tx)

	event, err := qtx.CreateEvent(c.Context(), queries.CreateEventParams{
		Name:        req.Name,
		EventDate:   eventDate,
		Description: &req.Description,
		CreatedBy:   userID,
	})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Veranstaltung konnte nicht erstellt werden",
			"code":  "INTERNAL_ERROR",
		})
	}

	_, err = qtx.CreateFloorPlan(c.Context(), event.ID)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Tischplan konnte nicht erstellt werden",
			"code":  "INTERNAL_ERROR",
		})
	}

	if planID.Valid {
		if _, _, err := applySeatingPlan(c.Context(), qtx, event.ID, planID); err != nil {
			return applyPlanError(c, err)
		}
	}

	if err := tx.Commit(c.Context()); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Interner Fehler",
			"code":  "INTERNAL_ERROR",
		})
	}

	return c.Status(fiber.StatusCreated).JSON(event)
}

func (h *EventHandler) List(c *fiber.Ctx) error {
	events, err := h.q.ListEvents(c.Context())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Veranstaltungen konnten nicht geladen werden",
			"code":  "INTERNAL_ERROR",
		})
	}
	return c.JSON(events)
}

func (h *EventHandler) Get(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, id); resp != nil {
		return resp
	}

	event, err := h.q.GetEvent(c.Context(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Veranstaltung nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}

	return c.JSON(event)
}

func (h *EventHandler) Update(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, id); resp != nil {
		return resp
	}

	var req createEventRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Anfrage",
			"code":  "BAD_REQUEST",
		})
	}

	if len(req.Name) == 0 || len(req.Name) > 255 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Name muss zwischen 1 und 255 Zeichen lang sein",
			"code":  "VALIDATION_ERROR",
		})
	}

	if len(req.Description) > 5000 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Beschreibung darf maximal 5000 Zeichen lang sein",
			"code":  "VALIDATION_ERROR",
		})
	}

	var eventDate pgtype.Date
	if req.EventDate != nil && *req.EventDate != "" {
		if err := eventDate.Scan(*req.EventDate); err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error": "Ungültiges Datumsformat",
				"code":  "VALIDATION_ERROR",
			})
		}
	}

	event, err := h.q.UpdateEvent(c.Context(), queries.UpdateEventParams{
		ID:          id,
		Name:        req.Name,
		EventDate:   eventDate,
		Description: &req.Description,
	})
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Veranstaltung nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	return c.JSON(event)
}

func (h *EventHandler) Delete(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, id); resp != nil {
		return resp
	}

	if err := h.q.DeleteEvent(c.Context(), id); err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Veranstaltung nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	return c.SendStatus(fiber.StatusNoContent)
}
