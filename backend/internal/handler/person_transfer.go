package handler

import (
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

const (
	// guestFileFormat identifies guest files, see GUEST_FILE_FORMAT in
	// frontend/src/components/guests/guest-data-menu.tsx.
	guestFileFormat    = "kagemuwa-guests"
	guestFileVersion   = 1
	maxImportGuests    = 2000
	maxImportedNameLen = 200
)

// guestFile is what admins download and upload. Seats are given by table name
// and seat number, so that a file also fits other events and seating plans.
type guestFile struct {
	Format     string         `json:"format"`
	Version    int            `json:"version"`
	Event      guestFileEvent `json:"event"`
	ExportedAt time.Time      `json:"exported_at"`
	Guests     []guestRecord  `json:"guests"`
}

type guestFileEvent struct {
	Name string      `json:"name"`
	Date pgtype.Date `json:"date"`
}

type guestRecord struct {
	Name        string     `json:"name"`
	BookedTable *string    `json:"booked_table"`
	Honorary    bool       `json:"honorary"`
	Seat        *guestSeat `json:"seat"`
}

type guestSeat struct {
	Table  string `json:"table"`
	Number int    `json:"number"`
}

// Export returns all guests of an event with their seats.
func (h *PersonHandler) Export(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("eventId"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Veranstaltungs-ID")
	}
	event, err := h.q.GetEvent(c.Context(), eventID)
	if err != nil {
		return planError(c, fiber.StatusNotFound, "NOT_FOUND", "Veranstaltung nicht gefunden")
	}
	loadError := func() error {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Gäste konnten nicht geladen werden")
	}
	persons, err := h.q.ListPersonsByEvent(c.Context(), eventID)
	if err != nil {
		return loadError()
	}
	floorPlan, err := h.q.GetFloorPlan(c.Context(), eventID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return loadError()
	}
	tables, err := tablesOf(floorPlan)
	if err != nil {
		return loadError()
	}
	return c.JSON(guestFile{
		Format:     guestFileFormat,
		Version:    guestFileVersion,
		Event:      guestFileEvent{Name: event.Name, Date: event.EventDate},
		ExportedAt: time.Now().UTC().Truncate(time.Second),
		Guests:     guestRecords(persons, tables),
	})
}

type importRequest struct {
	// "add" keeps the guests of the event, "replace" deletes them first
	Mode string    `json:"mode"`
	File guestFile `json:"file"`
}

// Import creates the guests of a file, either all of them or none. Guests whose
// seat does not exist or is taken are created without a seat.
func (h *PersonHandler) Import(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("eventId"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Veranstaltungs-ID")
	}
	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}
	var req importRequest
	if err := c.BodyParser(&req); err != nil {
		return planError(c, fiber.StatusBadRequest, "INVALID_FILE", "Die Datei enthält keine gültigen Gästedaten")
	}
	if req.Mode != "add" && req.Mode != "replace" {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Anfrage")
	}
	if err := checkGuestFile(req.File); err != nil {
		return planError(c, fiber.StatusBadRequest, "INVALID_FILE", err.Error())
	}

	internalError := func() error {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Gäste konnten nicht importiert werden")
	}
	tx, err := h.pool.Begin(c.Context())
	if err != nil {
		return internalError()
	}
	defer tx.Rollback(c.Context())
	q := h.q.WithTx(tx)

	// The lock keeps the tables from changing until the guests are seated
	floorPlan, err := q.LockFloorPlan(c.Context(), eventID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return internalError()
	}
	tables, err := tablesOf(floorPlan)
	if err != nil {
		return internalError()
	}
	if req.Mode == "replace" {
		if _, err := q.DeletePersonsByEvent(c.Context(), eventID); err != nil {
			return internalError()
		}
	}
	existing, err := q.ListPersonsByEvent(c.Context(), eventID)
	if err != nil {
		return internalError()
	}

	guests, unseated := importedGuests(req.File.Guests, tables, existing)
	for _, guest := range guests {
		guest.EventID = eventID
		if _, err := q.CreatePerson(c.Context(), guest); err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return planError(c, fiber.StatusConflict, "CONFLICT",
					"Die Platzierung hat sich inzwischen geändert. Bitte versuchen Sie es noch einmal.")
			}
			return internalError()
		}
	}
	if err := tx.Commit(c.Context()); err != nil {
		return internalError()
	}

	h.sse.Broadcast(uuidToString(eventID), "persons_imported", fiber.Map{"count": len(guests)})
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"imported": len(guests), "unseated": unseated})
}

// DeleteAll removes all guests of an event.
func (h *PersonHandler) DeleteAll(c *fiber.Ctx) error {
	eventID, err := parseUUID(c.Params("eventId"))
	if err != nil {
		return planError(c, fiber.StatusBadRequest, "BAD_REQUEST", "Ungültige Veranstaltungs-ID")
	}
	if resp := checkEventExists(c, h.q, eventID); resp != nil {
		return resp
	}
	count, err := h.q.DeletePersonsByEvent(c.Context(), eventID)
	if err != nil {
		return planError(c, fiber.StatusInternalServerError, "INTERNAL_ERROR", "Gäste konnten nicht gelöscht werden")
	}
	h.sse.Broadcast(uuidToString(eventID), "persons_deleted", fiber.Map{"count": count})
	return c.JSON(fiber.Map{"deleted": count})
}

// tablesOf returns the tables of an event, which has none without a floor plan.
func tablesOf(floorPlan queries.FloorPlan) ([]layoutTable, error) {
	if len(floorPlan.Layout) == 0 {
		return nil, nil
	}
	return parseTables(floorPlan.Layout)
}

// checkGuestFile returns an error whose message is meant for the user.
func checkGuestFile(file guestFile) error {
	if file.Format != guestFileFormat {
		return errors.New("Die Datei ist kein Gäste-Export dieser App")
	}
	if file.Version != guestFileVersion {
		return errors.New("Die Datei stammt aus einer anderen Version der App und kann nicht gelesen werden")
	}
	if len(file.Guests) == 0 {
		return errors.New("Die Datei enthält keine Gäste")
	}
	if len(file.Guests) > maxImportGuests {
		return fmt.Errorf("Es können höchstens %d Gäste auf einmal importiert werden", maxImportGuests)
	}
	for i, guest := range file.Guests {
		if n := utf8.RuneCountInString(strings.TrimSpace(guest.Name)); n == 0 || n > maxImportedNameLen {
			return fmt.Errorf("Gast Nr. %d in der Datei hat keinen gültigen Namen", i+1)
		}
	}
	return nil
}

// guestRecords describes guests independently of the IDs of an event.
func guestRecords(persons []queries.Person, tables []layoutTable) []guestRecord {
	seats := make(map[seatKey]guestSeat)
	for _, table := range tables {
		for ref, number := range table.seatNumbers() {
			seats[seatKey{table.ID, ref}] = guestSeat{Table: table.Label, Number: number}
		}
	}
	records := make([]guestRecord, 0, len(persons))
	for _, p := range persons {
		record := guestRecord{Name: p.Name, BookedTable: p.BookedTable, Honorary: p.Honorary}
		if isSeated(p) {
			if seat, ok := seats[seatKey{*p.TableRef, *p.SeatRef}]; ok {
				record.Seat = &seat
			}
		}
		records = append(records, record)
	}
	return records
}

// importedGuests turns the records of a file into new guests. Existing guests
// keep their seats. It also returns the number of guests who had a seat in the
// file but did not get it.
func importedGuests(records []guestRecord, tables []layoutTable, existing []queries.Person) ([]queries.CreatePersonParams, int) {
	type namedSeat struct {
		table  string
		number int
	}
	nameKey := func(name string) string {
		if formatted := formatTableName(&name); formatted != nil {
			return strings.ToLower(*formatted)
		}
		return ""
	}
	free := make(map[namedSeat]seatKey)
	seenTables := make(map[string]bool)
	taken := make(map[seatKey]bool)
	for _, p := range existing {
		if isSeated(p) {
			taken[seatKey{*p.TableRef, *p.SeatRef}] = true
		}
	}
	for _, table := range tables {
		name := nameKey(table.Label)
		if seenTables[name] {
			continue
		}
		seenTables[name] = true
		for ref, number := range table.seatNumbers() {
			if key := (seatKey{table.ID, ref}); !taken[key] {
				free[namedSeat{name, number}] = key
			}
		}
	}

	guests := make([]queries.CreatePersonParams, 0, len(records))
	unseated := 0
	for _, record := range records {
		guest := queries.CreatePersonParams{
			Name:        strings.TrimSpace(record.Name),
			Parked:      true,
			BookedTable: formatTableName(record.BookedTable),
			Honorary:    record.Honorary,
		}
		if record.Seat != nil {
			wanted := namedSeat{nameKey(record.Seat.Table), record.Seat.Number}
			if seat, ok := free[wanted]; ok {
				delete(free, wanted)
				guest.TableRef, guest.SeatRef, guest.Parked = &seat.table, &seat.seat, false
			} else {
				unseated++
			}
		}
		guests = append(guests, guest)
	}
	return guests, unseated
}
