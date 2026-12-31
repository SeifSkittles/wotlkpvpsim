package sim

import (
	"math"
	"testing"

	"github.com/wowsims/wotlk/sim/core"
	"github.com/wowsims/wotlk/sim/core/proto"
	"github.com/wowsims/wotlk/sim/core/stats"
	googleProto "google.golang.org/protobuf/proto"
)

// Exercise the editable frontend Onyxia opponent through the real class rotations,
// gear, damage pipeline and health-limited fight loop, rather than isolated formulas.
func TestOnyxiaPvpPresetEndToEnd(t *testing.T) {
	const iterations int32 = 20
	const health = 30000.0
	const duration = 60.0

	for _, preset := range []string{"FuryWarrior_p4", "FireMage_p4"} {
		t.Run(preset, func(t *testing.T) {
			request := presetRaidSimRequest(t, preset, iterations)
			request.SimOptions.RandomSeed = 773355
			request.SimOptions.DebugFirstIteration = false
			request.Encounter = &proto.Encounter{
				Duration:             duration,
				DurationVariation:    0,
				UseHealth:            true,
				ExecuteProportion_20: 0.2,
				ExecuteProportion_25: 0.25,
				ExecuteProportion_35: 0.35,
				Targets: []*proto.Target{{
					Name:      "Onyxia PvP opponent (example)",
					Level:     80,
					MobType:   proto.MobType_MobTypeHumanoid,
					PvpMode:   true,
					TankIndex: -1,
					Stats: stats.Stats{
						stats.Health:     health,
						stats.Armor:      10000,
						stats.Resilience: 1000,
					}.ToFloatArray(),
				}},
			}

			run := func() *proto.RaidSimResult {
				t.Helper()
				result := core.RunRaidSim(googleProto.Clone(request).(*proto.RaidSimRequest))
				if result.ErrorResult != "" {
					t.Fatal(result.ErrorResult)
				}
				if result.IterationsDone != iterations {
					t.Fatalf("completed %d iterations, want %d", result.IterationsDone, iterations)
				}
				dps := result.GetRaidMetrics().GetDps().GetAvg()
				fightDuration := result.GetAvgIterationDuration()
				if dps <= 0 || math.IsNaN(dps) || math.IsInf(dps, 0) {
					t.Fatalf("invalid damage output: %v DPS", dps)
				}
				if fightDuration <= 0 || fightDuration > duration || math.IsNaN(fightDuration) || math.IsInf(fightDuration, 0) {
					t.Fatalf("invalid fight duration: %v, want (0, %v] seconds", fightDuration, duration)
				}
				return result
			}

			healthLimited := run()
			if healthLimited.AvgIterationDuration >= duration {
				t.Fatalf("the geared %s did not defeat the example opponent before its %v-second limit", preset, duration)
			}
			var totalDamage func(*proto.UnitMetrics) float64
			totalDamage = func(unit *proto.UnitMetrics) float64 {
				damage := 0.0
				for _, action := range unit.GetActions() {
					for _, target := range action.GetTargets() {
						damage += target.GetDamage()
					}
				}
				for _, pet := range unit.GetPets() {
					damage += totalDamage(pet)
				}
				return damage
			}
			player := healthLimited.GetRaidMetrics().GetParties()[0].GetPlayers()[0]
			if damage := totalDamage(player) / float64(iterations); damage < health {
				t.Fatalf("fight ended after only %v damage per iteration, below opponent health %v", damage, health)
			}

			// With the health stop disabled, identical seeds and durations make this
			// a comparison of sustained damage rather than different kill lengths.
			request.Encounter.UseHealth = false
			withResilience := run()
			request.Encounter.Targets[0].Stats[stats.Resilience] = 0
			withoutResilience := run()
			if withResilience.AvgIterationDuration != duration || withoutResilience.AvgIterationDuration != duration {
				t.Fatal("fixed-duration mode ended early because of target health")
			}
			withDPS := withResilience.RaidMetrics.Dps.Avg
			withoutDPS := withoutResilience.RaidMetrics.Dps.Avg
			if withDPS >= withoutDPS {
				t.Fatalf("1,000 resilience should reduce sustained damage: got %v DPS, versus %v at zero resilience", withDPS, withoutDPS)
			}
			t.Logf("health stop: %.3fs; sustained damage: %.1f DPS at 1,000 resilience, %.1f at zero", healthLimited.AvgIterationDuration, withDPS, withoutDPS)
		})
	}
}
