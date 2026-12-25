package handler

import (
	"github.com/gofiber/fiber/v2"
	"github.com/jgotz/platzhalter/backend/internal/db/queries"
)

type SettingsHandler struct {
	q *queries.Queries
}

func NewSettingsHandler(q *queries.Queries) *SettingsHandler {
	return &SettingsHandler{q: q}
}

// updateSettingsRequest holds lengths in centimetres. A nil count means that
// the stock is not recorded.
type updateSettingsRequest struct {
	HallLength  int32  `json:"hall_length"`
	HallWidth   int32  `json:"hall_width"`
	TableLength int32  `json:"table_length"`
	TableWidth  int32  `json:"table_width"`
	TableCount  *int32 `json:"table_count"`
	ChairLength int32  `json:"chair_length"`
	ChairWidth  int32  `json:"chair_width"`
	ChairCount  *int32 `json:"chair_count"`
	StairsWidth int32  `json:"stairs_width"`
	StairsDepth int32  `json:"stairs_depth"`
	StairsSteps int32  `json:"stairs_steps"`
	// How the two physical tables of one logical table stand
	TableArrangement string `json:"table_arrangement"`
}

func (r updateSettingsRequest) valid() bool {
	between := func(v, min, max int32) bool { return v >= min && v <= max }
	count := func(v *int32) bool { return v == nil || between(*v, 0, 10000) }

	return between(r.HallLength, 500, 10000) && between(r.HallWidth, 500, 10000) &&
		between(r.TableLength, 20, 500) && between(r.TableWidth, 20, 500) &&
		between(r.ChairLength, 20, 150) && between(r.ChairWidth, 20, 150) &&
		between(r.StairsWidth, 50, 1000) && between(r.StairsDepth, 20, 500) &&
		between(r.StairsSteps, 1, 20) &&
		(r.TableArrangement == "end_to_end" || r.TableArrangement == "side_by_side") &&
		count(r.TableCount) && count(r.ChairCount)
}

func (h *SettingsHandler) Get(c *fiber.Ctx) error {
	settings, err := h.q.GetSettings(c.Context())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Einstellungen konnten nicht geladen werden",
			"code":  "INTERNAL_ERROR",
		})
	}
	return c.JSON(settings)
}

func (h *SettingsHandler) Update(c *fiber.Ctx) error {
	var req updateSettingsRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ungültige Anfrage",
			"code":  "BAD_REQUEST",
		})
	}

	if !req.valid() {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error": "Ein Wert liegt außerhalb des zulässigen Bereichs",
			"code":  "VALIDATION_ERROR",
		})
	}

	settings, err := h.q.UpdateSettings(c.Context(), queries.UpdateSettingsParams{
		HallLength:       req.HallLength,
		HallWidth:        req.HallWidth,
		TableLength:      req.TableLength,
		TableWidth:       req.TableWidth,
		TableCount:       req.TableCount,
		ChairLength:      req.ChairLength,
		ChairWidth:       req.ChairWidth,
		ChairCount:       req.ChairCount,
		StairsWidth:      req.StairsWidth,
		StairsDepth:      req.StairsDepth,
		StairsSteps:      req.StairsSteps,
		TableArrangement: req.TableArrangement,
	})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error": "Einstellungen konnten nicht gespeichert werden",
			"code":  "INTERNAL_ERROR",
		})
	}
	return c.JSON(settings)
}
