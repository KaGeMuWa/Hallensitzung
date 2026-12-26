package handler

import "testing"

func TestFormatTableName(t *testing.T) {
	for in, want := range map[string]string{
		"5":            "Tisch 5",
		" 12 ":         "Tisch 12",
		"Tisch 5":      "Tisch 5",
		"tisch5":       "Tisch 5",
		"TISCH  05":    "Tisch 5",
		"Tisch Nr. 10": "Tisch 10",
		"T5":           "Tisch 5",
		"#7":           "Tisch 7",
		"Ehrentisch":   "Ehrentisch",
		"Tisch 5a":     "Tisch 5a",
		"Stammtisch 2": "Stammtisch 2",
	} {
		if got := formatTableName(&in); got == nil || *got != want {
			t.Errorf("%q: got %v, want %q", in, got, want)
		}
	}
	empty := "  "
	if got := formatTableName(&empty); got != nil {
		t.Errorf("blank name: got %q, want nil", *got)
	}
	if formatTableName(nil) != nil {
		t.Error("nil should stay nil")
	}
}
