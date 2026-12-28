package handler

import (
	"testing"

	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

func TestMaySwitchSeats(t *testing.T) {
	ref := "x"
	guest := func(honorary, seated bool) queries.Person {
		p := queries.Person{Honorary: honorary}
		if seated {
			p.TableRef, p.SeatRef = &ref, &ref
		}
		return p
	}
	tests := []struct {
		name string
		a, b queries.Person
		swap bool
		want bool
	}{
		{"guests swap", guest(false, true), guest(false, true), true, true},
		{"guests of honor swap", guest(true, true), guest(true, true), true, true},
		{"guest of honor swaps with guest", guest(true, true), guest(false, true), true, false},
		{"guest swaps with guest of honor", guest(false, true), guest(true, true), true, false},
		{"guest replaces guest", guest(false, true), guest(false, true), false, true},
		{"guest replaces guest of honor", guest(false, true), guest(true, true), false, false},
		{"guest of honor replaces guest of honor", guest(true, true), guest(true, true), false, false},
		{"seated guest of honor replaces guest", guest(true, true), guest(false, true), false, false},
		{"guest of honor without seat replaces guest", guest(true, false), guest(false, true), false, true},
	}
	for _, tt := range tests {
		if got := maySwitchSeats(tt.a, tt.b, tt.swap); got != tt.want {
			t.Errorf("%s: got %v, want %v", tt.name, got, tt.want)
		}
	}
}
