package core

import "github.com/wowsims/wotlk/sim/core/stats"

// Resilience uses the level-80 3.3.5 rating conversions. Critical damage
// reduction caps at 33%; the separate player damage reduction caps at 100%.
// Reference: TrinityCore's 3.3.5 Unit.h GetCombatRatingDamageReduction callers.
// https://github.com/TrinityCore/TrinityCore/blob/3.3.5/src/server/game/Entities/Unit/Unit.h
func (unit *Unit) resilienceCritReduction() float64 {
	return max(0, unit.stats[stats.Resilience]) / ResilienceRatingPerCritReductionChance / 100
}

func (unit *Unit) resilienceCritDamageMultiplier() float64 {
	reduction := max(0, unit.stats[stats.Resilience]) / ResilienceRatingPerCritDamageReductionPercent / 100
	return 1 - min(reduction, 0.33)
}

func (unit *Unit) resilienceDamageMultiplier() float64 {
	reduction := max(0, unit.stats[stats.Resilience]) / ResilienceRatingPerDamageReductionPercent / 100
	return 1 - min(reduction, 1)
}
