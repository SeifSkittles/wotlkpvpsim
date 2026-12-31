package core

import (
	"math"
	"testing"

	"github.com/wowsims/wotlk/sim/core/proto"
	"github.com/wowsims/wotlk/sim/core/stats"
)

func pvpTestSpell(attackerType UnitType, resilience float64) (*Spell, *Unit, *AttackTable) {
	attacker := &Unit{Type: attackerType, Level: 80, PseudoStats: stats.NewPseudoStats()}
	defender := &Unit{Type: EnemyUnit, Level: 80, PseudoStats: stats.NewPseudoStats()}
	defender.PseudoStats.PvpMode = true
	defender.stats[stats.Resilience] = resilience
	table := NewAttackTable(attacker, defender)
	attacker.AttackTables = []*AttackTable{table}
	spell := &Spell{
		Unit: attacker, SpellSchool: SpellSchoolPhysical, SchoolIndex: stats.SchoolIndexPhysical,
		CritMultiplier: 2, DamageMultiplier: 1, DamageMultiplierAdditive: 1,
		SpellMetrics: make([]SpellMetrics, 1),
	}
	return spell, defender, table
}

func TestPvPResilienceReducesDirectAndSnapshotCritChance(t *testing.T) {
	for _, attackerType := range []UnitType{PlayerUnit, PetUnit} {
		spell, target, table := pvpTestSpell(attackerType, 10*ResilienceRatingPerCritReductionChance)
		spell.Unit.stats[stats.MeleeCrit] = 30 * CritRatingPerCritChance
		spell.Unit.stats[stats.SpellCrit] = 30 * CritRatingPerCritChance
		if got := spell.PhysicalCritChance(table); math.Abs(got-0.20) > 1e-12 {
			t.Errorf("attacker %v: physical crit = %v, want 20%%", attackerType, got)
		}
		if got := spell.SpellCritChance(target); math.Abs(got-0.20) > 1e-12 {
			t.Errorf("attacker %v: spell crit = %v, want 20%%", attackerType, got)
		}
		// DoTs snapshot these same methods. Target resilience must already be in
		// the snapshot, rather than only modifying damage after a crit rolls.
		dot := &Dot{Spell: spell, SnapshotCritChance: spell.SpellCritChance(target)}
		result := &SpellResult{Target: target, Damage: 1000}
		dot.OutcomeExpectedMagicSnapshotCrit(nil, result, table)
		if want := 1000 * (1 + 0.20*(2*0.78-1)); math.Abs(result.Damage-want) > 1e-9 {
			t.Errorf("snapshot expected damage = %v, want %v", result.Damage, want)
		}
		// Expected damage must not use a negative critical chance.
		target.stats[stats.Resilience] = 40 * ResilienceRatingPerCritReductionChance
		if got := spell.PhysicalCritChance(table); got != 0 {
			t.Errorf("physical crit = %v, want zero below resilience suppression", got)
		}
		if got := spell.SpellCritChance(target); got != 0 {
			t.Errorf("spell crit = %v, want zero below resilience suppression", got)
		}
	}
}

func TestPvPResilienceDamageBoundsAndSources(t *testing.T) {
	for _, tc := range []struct {
		name       string
		attacker   UnitType
		resilience float64
		want       float64
	}{
		{"player 10 percent resilience", PlayerUnit, 10 * ResilienceRatingPerCritReductionChance, 0.8},
		{"pet 10 percent resilience", PetUnit, 10 * ResilienceRatingPerCritReductionChance, 0.8},
		{"NPC damage unaffected", EnemyUnit, 10 * ResilienceRatingPerCritReductionChance, 1},
		{"zero resilience", PlayerUnit, 0, 1},
		{"negative resilience cannot amplify", PlayerUnit, -100, 1},
		{"extreme resilience cannot reverse damage", PlayerUnit, 100000, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			spell, _, table := pvpTestSpell(tc.attacker, tc.resilience)
			for _, periodic := range []bool{false, true} {
				if got := spell.TargetDamageMultiplier(table, periodic); math.Abs(got-tc.want) > 1e-12 {
					t.Errorf("periodic=%v: damage multiplier = %v, want %v", periodic, got, tc.want)
				}
			}
		})
	}
}

func TestPvPResilienceCriticalDamageCapAcrossOutcomes(t *testing.T) {
	spell, target, table := pvpTestSpell(PlayerUnit, 20*ResilienceRatingPerCritReductionChance)
	spell.Unit.stats[stats.MeleeCrit] = 200 * CritRatingPerCritChance
	spell.Unit.stats[stats.SpellCrit] = 200 * CritRatingPerCritChance
	dot := &Dot{Spell: spell, SnapshotCritChance: 1}
	sim := NewSim(&proto.RaidSimRequest{Raid: &proto.Raid{}, Encounter: &proto.Encounter{}, SimOptions: &proto.SimOptions{RandomSeed: 1}})
	for name, outcome := range map[string]OutcomeApplier{
		"direct magic":         spell.OutcomeMagicCrit,
		"magic hit and crit":   spell.OutcomeMagicHitAndCrit,
		"physical white":       spell.OutcomeMeleeWhite,
		"physical special":     spell.OutcomeMeleeSpecialCritOnly,
		"physical tick":        dot.OutcomeTickPhysicalCrit,
		"snapshot tick":        dot.OutcomeSnapshotCrit,
		"magic snapshot tick":  dot.OutcomeMagicHitAndSnapshotCrit,
		"ranged snapshot tick": dot.OutcomeRangedHitAndCritSnapshot,
	} {
		t.Run(name, func(t *testing.T) {
			// Remove hit RNG so the assertion concerns critical damage only.
			table.BaseMissChance, table.BaseSpellMissChance = 0, 0
			table.BaseDodgeChance, table.BaseParryChance, table.BaseBlockChance, table.BaseGlanceChance = 0, 0, 0, 0
			result := &SpellResult{Target: target, Damage: 1000}
			outcome(sim, result, table)
			if !result.DidCrit() || math.Abs(result.Damage-1340) > 1e-9 {
				t.Errorf("outcome=%v damage=%v, want critical for 1340 at the 33%% cap", result.Outcome, result.Damage)
			}
		})
	}
}

func TestPvPResilienceCombinesCriticalAndGeneralReduction(t *testing.T) {
	spell, target, _ := pvpTestSpell(PlayerUnit, 10*ResilienceRatingPerCritReductionChance)
	spell.Unit.stats[stats.SpellCrit] = 200 * CritRatingPerCritChance
	spell.Flags |= SpellFlagIgnoreResists
	sim := NewSim(&proto.RaidSimRequest{Raid: &proto.Raid{}, Encounter: &proto.Encounter{}, SimOptions: &proto.SimOptions{RandomSeed: 1}})
	for _, periodic := range []bool{false, true} {
		var result *SpellResult
		if periodic {
			result = spell.CalcPeriodicDamage(sim, target, 1000, spell.OutcomeMagicCrit)
		} else {
			result = spell.CalcDamage(sim, target, 1000, spell.OutcomeMagicCrit)
		}
		// 10% critical chance reduction gives 22% critical damage reduction
		// and 20% general reduction: 1000 * 2 * 0.78 * 0.80 = 1248.
		if !result.DidCrit() || math.Abs(result.Damage-1248) > 1e-9 {
			t.Errorf("periodic=%v: damage=%v outcome=%v, want a critical for 1248", periodic, result.Damage, result.Outcome)
		}
		spell.DisposeResult(result)
	}
}

func TestPvPStunPreventsDodgeParryAndBlock(t *testing.T) {
	spell, target, table := pvpTestSpell(PlayerUnit, 0)
	spell.Unit.PseudoStats.InFrontOfTarget = true
	target.PseudoStats.CanBlock, target.PseudoStats.CanParry = true, true
	table.BaseDodgeChance, table.BaseParryChance, table.BaseBlockChance = 1, 1, 1
	for name, apply := range map[string]func(*Spell, *AttackTable, float64, *float64) bool{
		"dodge": (&SpellResult{Target: target, Damage: 1000}).applyAttackTableDodge,
		"parry": (&SpellResult{Target: target, Damage: 1000}).applyAttackTableParry,
		"block": (&SpellResult{Target: target, Damage: 1000}).applyAttackTableBlock,
	} {
		t.Run(name, func(t *testing.T) {
			target.PseudoStats.Stunned = false
			chance := 0.0
			if !apply(spell, table, 0.5, &chance) {
				t.Fatal("defender should avoid while unstunned at 100% chance")
			}
			target.PseudoStats.Stunned = true
			chance = 0
			if apply(spell, table, 0.5, &chance) || chance != 0 {
				t.Error("stunned PvP defender avoided or consumed attack-table chance")
			}
		})
	}
}

func TestPvPBehindTargetAvoidanceAndPvEGlancing(t *testing.T) {
	spell, target, table := pvpTestSpell(PlayerUnit, 0)
	table.BaseDodgeChance, table.BaseGlanceChance = 1, 1
	result := &SpellResult{Target: target, Damage: 1000}
	chance := 0.0
	if result.applyAttackTableDodge(spell, table, 0.5, &chance) || result.applyAttackTableGlance(spell, table, 0.5, &chance) {
		t.Error("attacks from behind a PvP target should neither be dodged nor glance")
	}
	// Monsters retain their dodge and glancing behavior for the same attack.
	target.PseudoStats.PvpMode = false
	chance = 0
	if !result.applyAttackTableDodge(spell, table, 0.5, &chance) {
		t.Error("PvE target lost its dodge chance from behind")
	}
	chance = 0
	if !result.applyAttackTableGlance(spell, table, 0.5, &chance) {
		t.Error("PvE target lost glancing blows")
	}
}

func TestPvPTargetDefaultLevel(t *testing.T) {
	if got := NewTarget(&proto.Target{PvpMode: true}, 0).Level; got != 80 {
		t.Errorf("default PvP target level = %v, want 80", got)
	}
	if got := NewTarget(&proto.Target{}, 0).Level; got != 83 {
		t.Errorf("default PvE target level = %v, want 83", got)
	}
	if got := NewTarget(&proto.Target{PvpMode: true, Level: 79}, 0).Level; got != 79 {
		t.Errorf("explicit PvP target level = %v, want 79", got)
	}
}
