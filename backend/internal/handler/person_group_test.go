package handler

import "testing"

func TestLastGuestNumber(t *testing.T) {
	existing := []string{"Müller", "Müller 2", "müller 10", "Müller Anna 30", "Meier 20", "Müller x"}
	for name, want := range map[string]int{"Müller": 10, "Meier": 20, "Müller Anna": 30, "Schmidt": 0} {
		if got := lastGuestNumber(existing, name); got != want {
			t.Errorf("%s: got %d, want %d", name, got, want)
		}
	}
}
