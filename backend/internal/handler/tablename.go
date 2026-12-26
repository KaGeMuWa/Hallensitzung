package handler

import (
	"regexp"
	"strings"
)

var tableNumber = regexp.MustCompile(`(?i)^(?:tisch|table|t)?\.?\s*(?:nr\.?|no\.?|#)?\s*0*(\d{1,4})\.?$`)

// formatTableName brings the table a guest booked into the form "Tisch 5" if it
// is just a number in some notation, such as "5", "tisch5" or "Tisch Nr. 05".
// Other names stay as they are, an empty name becomes nil.
// Keep in sync with frontend/src/lib/floorplan/table-name.ts.
func formatTableName(name *string) *string {
	if name == nil {
		return nil
	}
	s := strings.TrimSpace(*name)
	if s == "" {
		return nil
	}
	if m := tableNumber.FindStringSubmatch(s); m != nil {
		s = "Tisch " + m[1]
	}
	return &s
}
