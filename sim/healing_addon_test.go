package sim

import (
	"math"
	"testing"

	"github.com/wowsims/wotlk/sim/core/proto"
)

// The addon bridge exports selected-player effective HPS and raid survival metrics,
// rather than raid totals or incidental DPS. Verify those fields with real agents,
// gear and APLs for every healer engine used by that workflow.
func TestHealingAddonMetrics(t *testing.T) {
	specs := []proto.Spec{
		proto.Spec_SpecHolyPaladin,
		proto.Spec_SpecRestorationDruid,
		proto.Spec_SpecRestorationShaman,
		proto.Spec_SpecHealingPriest,
	}
	for _, spec := range specs {
		t.Run(spec.String(), func(t *testing.T) {
			player := teamHealer("Addon character", spec)
			var coHealers []*proto.Player
			// Standard 25-player team, replacing the selected agent's seat.
			team := []proto.Spec{
				proto.Spec_SpecHolyPaladin, proto.Spec_SpecHolyPaladin,
				proto.Spec_SpecRestorationShaman, proto.Spec_SpecHealingPriest,
				proto.Spec_SpecRestorationDruid,
			}
			replaced := false
			for i, other := range team {
				if !replaced && other == spec {
					replaced = true
					continue
				}
				coHealers = append(coHealers, teamHealer("Co-healer "+string(rune('A'+i)), other))
			}
			result := runHealerTeam(t, proto.HealingEncounter_RaidSize25, player, coHealers)
			selected := result.RaidMetrics.Parties[0].Players[0]
			if selected.Name != player.Name || selected.Hps == nil || selected.RawHps == nil || selected.Hps.Avg <= 0 || selected.RawHps.Avg < selected.Hps.Avg {
				t.Fatalf("missing selected-player effective/raw healing: %v", selected)
			}
			healing := result.HealingEncounterMetrics
			if healing == nil || healing.DamageTaken == nil || healing.DamageTaken.Avg <= 0 || healing.Deaths == nil {
				t.Fatal("missing incoming damage or raid survival metrics")
			}
			var selectedHealing *proto.HealingEncounterUnitMetrics
			for _, unit := range healing.Units {
				if unit.UnitIndex == 0 && unit.Role == "Healer" {
					selectedHealing = unit
					break
				}
			}
			if selectedHealing == nil {
				t.Fatal("missing selected healer encounter metrics")
			}
			for name, value := range map[string]float64{
				"effective HPS": selected.Hps.Avg, "HPS deviation": selected.Hps.Stdev,
				"raw HPS": selected.RawHps.Avg, "raid deaths": healing.Deaths.Avg,
				"unhealed per second": healing.UnhealedPerSecond, "seconds below 35%": healing.SecondsBelow_35,
				"seconds OOM": selected.SecondsOomAvg, "player would-die events": selectedHealing.Deaths,
			} {
				if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
					t.Errorf("invalid %s: %v", name, value)
				}
			}
			t.Logf("effective %.0f HPS, raw %.0f HPS, raid deaths %.2f", selected.Hps.Avg, selected.RawHps.Avg, healing.Deaths.Avg)
		})
	}
}
