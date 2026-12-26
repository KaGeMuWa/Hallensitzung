package handler

import (
	"fmt"
	"testing"
)

func testTable(t *testing.T, id, label string, top, right, bottom, left int) layoutTable {
	t.Helper()
	tables, err := parseTables(fmt.Appendf(nil,
		`{"tables":[{"id":%q,"label":%q,"edges":{"top":{"seatCount":%d},"right":{"seatCount":%d},"bottom":{"seatCount":%d},"left":{"seatCount":%d}}}]}`,
		id, label, top, right, bottom, left))
	if err != nil {
		t.Fatal(err)
	}
	return tables[0]
}

func TestSeatNumbers(t *testing.T) {
	got := testTable(t, "a", "Tisch 1", 3, 1, 2, 1).seatNumbers()
	want := map[string]int{
		"top-0": 5, "top-1": 3, "top-2": 1,
		"bottom-0": 2, "bottom-1": 4,
		"right-0": 6, "left-0": 7,
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestMapSeats(t *testing.T) {
	old := []layoutTable{
		testTable(t, "a", "Tisch 1", 2, 0, 2, 0),
		testTable(t, "b", "Tisch 2", 2, 0, 2, 0),
		testTable(t, "c", "Tisch 9", 2, 0, 2, 0),
	}
	seats := mapSeats(old, []layoutTable{
		testTable(t, "x", "Tisch 1", 3, 0, 1, 0),    // same name, other seats
		testTable(t, "b", "Ehrentisch", 2, 0, 2, 0), // same table, renamed
	})

	for from, want := range map[seatKey]seatKey{
		{"a", "top-1"}:    {"x", "top-2"}, // number 1
		{"a", "top-0"}:    {"x", "top-1"}, // number 3
		{"a", "bottom-0"}: {"x", "bottom-0"},
		{"b", "top-0"}:    {"b", "top-0"},
	} {
		if got := seats[from]; got != want {
			t.Errorf("%v: got %v, want %v", from, got, want)
		}
	}
	for _, gone := range []seatKey{{"a", "bottom-1"}, {"c", "top-0"}} {
		if got, ok := seats[gone]; ok {
			t.Errorf("%v should have no counterpart, got %v", gone, got)
		}
	}
}
