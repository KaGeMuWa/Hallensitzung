package handler

import (
	"fmt"
	"regexp"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

func parseUUID(s string) (pgtype.UUID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return pgtype.UUID{}, fmt.Errorf("ungültige UUID: %w", err)
	}
	return pgtype.UUID{Bytes: u, Valid: true}, nil
}

func uuidToString(u pgtype.UUID) string {
	if !u.Valid {
		return ""
	}
	uid := uuid.UUID(u.Bytes)
	return uid.String()
}

// checkEventExists returns a 404 error if there is no such event, or nil.
// All authenticated users work on all events, so there is no ownership check.
func checkEventExists(c *fiber.Ctx, q *queries.Queries, eventID pgtype.UUID) error {
	if _, err := q.GetEvent(c.Context(), eventID); err != nil {
		return fiber.NewError(fiber.StatusNotFound, "Veranstaltung nicht gefunden")
	}
	return nil
}

var hexColorRegexp = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
