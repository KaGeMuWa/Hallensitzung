package handler

import (
	"reflect"
	"strings"
	"testing"

	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

func transferTables(t *testing.T, id, label string) []layoutTable {
	t.Helper()
	tables, err := parseTables([]byte(`{"tables":[{"id":"` + id + `","label":"` + label +
		`","edges":{"top":{"seatCount":2},"bottom":{"seatCount":2},"left":{"seatCount":1}}}]}`))
	if err != nil {
		t.Fatal(err)
	}
	return tables
}

func toPersons(guests []queries.CreatePersonParams) []queries.Person {
	persons := make([]queries.Person, len(guests))
	for i, g := range guests {
		persons[i] = queries.Person{Name: g.Name, TableRef: g.TableRef, SeatRef: g.SeatRef,
			Parked: g.Parked, BookedTable: g.BookedTable, Honorary: g.Honorary}
	}
	return persons
}

func TestGuestTransferRoundTrip(t *testing.T) {
	booked := "Tisch 1"
	records := []guestRecord{
		{Name: "Anna", BookedTable: &booked, Honorary: true, Seat: &guestSeat{"Tisch 1", 1}},
		{Name: "Bert", Seat: &guestSeat{"Tisch 1", 5}},
		{Name: "Cleo", BookedTable: &booked},
	}
	guests, unseated := importedGuests(records, transferTables(t, "a", "Tisch 1"), nil)
	if unseated != 0 {
		t.Fatalf("unseated: got %d, want 0", unseated)
	}
	if got := *guests[0].SeatRef; got != "top-1" {
		t.Errorf("seat 1: got %s, want top-1", got)
	}
	if got := guestRecords(toPersons(guests), transferTables(t, "a", "Tisch 1")); !reflect.DeepEqual(got, records) {
		t.Errorf("got %+v, want %+v", got, records)
	}
}

func TestImportedGuestsWithoutSeat(t *testing.T) {
	tables := transferTables(t, "b", "tisch 01")
	table, seat := "b", "bottom-0"
	existing := []queries.Person{{TableRef: &table, SeatRef: &seat}}
	guests, unseated := importedGuests([]guestRecord{
		{Name: "other notation", Seat: &guestSeat{"Tisch 1", 1}},
		{Name: "same seat again", Seat: &guestSeat{"Tisch 1", 1}},
		{Name: "taken", Seat: &guestSeat{"Tisch 1", 2}},
		{Name: "no such seat", Seat: &guestSeat{"Tisch 1", 99}},
		{Name: "no such table", Seat: &guestSeat{"Tisch 2", 1}},
	}, tables, existing)
	if unseated != 4 || len(guests) != 5 {
		t.Fatalf("got %d guests, %d unseated, want 5 and 4", len(guests), unseated)
	}
	for i, g := range guests {
		if g.Parked != (i > 0) || (g.SeatRef == nil) != (i > 0) {
			t.Errorf("%s: parked %v, seat %v", g.Name, g.Parked, g.SeatRef)
		}
	}
}

func TestCheckGuestFile(t *testing.T) {
	file := func(names ...string) guestFile {
		f := guestFile{Format: guestFileFormat, Version: guestFileVersion}
		for _, name := range names {
			f.Guests = append(f.Guests, guestRecord{Name: name})
		}
		return f
	}
	otherFormat, otherVersion := file("Anna"), file("Anna")
	otherFormat.Format, otherVersion.Version = "", 2
	for name, tt := range map[string]struct {
		file guestFile
		ok   bool
	}{
		"valid":         {file("Anna", "Bo"), true},
		"empty":         {file(), false},
		"blank name":    {file("Anna", " "), false},
		"long name":     {file(strings.Repeat("ä", 201)), false},
		"other format":  {otherFormat, false},
		"other version": {otherVersion, false},
	} {
		if err := checkGuestFile(tt.file); (err == nil) != tt.ok {
			t.Errorf("%s: got %v", name, err)
		}
	}
}
