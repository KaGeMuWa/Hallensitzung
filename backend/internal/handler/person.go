package handler

import (
	"errors"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

type PersonHandler struct {
	q    *queries.Queries
	pool *pgxpool.Pool
	sse  *SSEHandler
}

func NewPersonHandler(q *queries.Queries, pool *pgxpool.Pool, sse *SSEHandler) *PersonHandler {
	return &PersonHandler{q: q, pool: pool, sse: sse}
}

type createPersonRequest struct {
	Name        string  `json:"name"`
	TableRef    *string `json:"table_ref"`
	SeatRef     *string `json:"seat_ref"`
	BookedTable *string `json:"booked_table"`
	Honorary    bool    `json:"honorary"`
}

func (h *PersonHandler) Create(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("eventId"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}

	var req createPersonRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Anfrage",
			"code":  "BAD_REQUEST",
		})
	}

	if len(req.Name) < 2 || len(req.Name) > 80 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Name muss zwischen 2 und 80 Zeichen lang sein",
			"code":  "VALIDATION_ERROR",
		})
	}

	parked := req.TableRef == nil || req.SeatRef == nil

	person, err := h.q.CreatePerson(c.Context(), queries.CreatePersonParams{
		EventID:     eventID,
		Name:        req.Name,
		TableRef:    req.TableRef,
		SeatRef:     req.SeatRef,
		Parked:      parked,
		BookedTable: formatTableName(req.BookedTable),
		Honorary:    req.Honorary,
	})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Gast konnte nicht erstellt werden",
			"code":  "INTERNAL_ERROR",
		})
	}

	h.sse.Broadcast(uuidToString(eventID), "person_created", person)
	return c.Status(fiber.StatusCreated).JSON(person)
}

func (h *PersonHandler) List(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("eventId"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Veranstaltungs-ID",
			"code":  "BAD_REQUEST",
		})
	}

	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}

	persons, err := h.q.ListPersonsByEvent(c.Context(), eventID)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Gäste konnten nicht geladen werden",
			"code":  "INTERNAL_ERROR",
		})
	}
	return c.JSON(persons)
}

type updatePersonRequest struct {
	Name        string  `json:"name"`
	BookedTable *string `json:"booked_table"`
	// Unchanged if missing
	Honorary *bool `json:"honorary"`
}

func (h *PersonHandler) Update(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Gast-ID",
			"code":  "BAD_REQUEST",
		})
	}

	existing, err := h.q.GetPerson(c.Context(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	if resp := checkEventExists(c, h.q, existing.EventID); resp != nil {
		return resp
	}

	var req updatePersonRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Anfrage",
			"code":  "BAD_REQUEST",
		})
	}

	honorary := existing.Honorary
	if req.Honorary != nil {
		honorary = *req.Honorary
	}

	person, err := h.q.UpdatePerson(c.Context(), queries.UpdatePersonParams{
		ID:          id,
		Name:        req.Name,
		BookedTable: formatTableName(req.BookedTable),
		Honorary:    honorary,
	})
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	return c.JSON(person)
}

type assignSeatRequest struct {
	TableRef string `json:"table_ref"`
	SeatRef  string `json:"seat_ref"`
}

func (h *PersonHandler) AssignSeat(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Gast-ID",
			"code":  "BAD_REQUEST",
		})
	}

	existing, err := h.q.GetPerson(c.Context(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	if resp := checkEventExists(c, h.q, existing.EventID); resp != nil {
		return resp
	}

	var req assignSeatRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Anfrage",
			"code":  "BAD_REQUEST",
		})
	}

	if hasFixedSeat(existing) {
		return fixedSeatError(c)
	}

	person, err := h.q.AssignSeat(c.Context(), queries.AssignSeatParams{
		ID:       id,
		TableRef: &req.TableRef,
		SeatRef:  &req.SeatRef,
	})
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return c.Status(fiber.StatusConflict).JSON(fiber.Map{
				"error": "Platz ist bereits belegt",
				"code":  "CONFLICT",
			})
		}
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Platz konnte nicht zugewiesen werden",
			"code":  "INTERNAL_ERROR",
		})
	}

	if existing.EventID.Valid {
		h.sse.Broadcast(uuidToString(existing.EventID), "seat_assigned", person)
	}

	return c.JSON(person)
}

func (h *PersonHandler) Park(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Gast-ID",
			"code":  "BAD_REQUEST",
		})
	}

	existing, err := h.q.GetPerson(c.Context(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	if resp := checkEventExists(c, h.q, existing.EventID); resp != nil {
		return resp
	}

	person, err := h.q.ParkPerson(c.Context(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}

	if existing.EventID.Valid {
		h.sse.Broadcast(uuidToString(existing.EventID), "person_parked", person)
	}

	return c.JSON(person)
}

func (h *PersonHandler) Delete(c *fiber.Ctx) error {
	id, err := parseUUID(c.Params("id"))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Gast-ID",
			"code":  "BAD_REQUEST",
		})
	}

	// Get person before delete for SSE and ownership check
	person, err := h.q.GetPerson(c.Context(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}
	if resp := checkEventExists(c, h.q, person.EventID); resp != nil {
		return resp
	}

	if err := h.q.DeletePerson(c.Context(), id); err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"error": "Gast nicht gefunden",
			"code":  "NOT_FOUND",
		})
	}

	if person.EventID.Valid {
		h.sse.Broadcast(uuidToString(person.EventID), "person_deleted", fiber.Map{"id": uuidToString(id)})
	}

	return c.SendStatus(fiber.StatusNoContent)
}
