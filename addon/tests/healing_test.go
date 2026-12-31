package addon_test

import "testing"

func TestHealingResultsAndAdvice(t *testing.T) {
	for _, class := range []string{"PALADIN", "DRUID", "SHAMAN", "PRIEST"} {
		t.Run(class, func(t *testing.T) {
			L := newVM(t, true)
			runLua(t, L, `
function UnitClass() return "Healer", "`+class+`" end
TEST_FIRE("PLAYER_LOGIN")
local P = OnyxiaPvE
local function copy(t) return assert(P.JSONDecode(assert(P.JSONEncode(t)))) end
local value, profile = TEST_RESULT()
value.character.class = profile.character.class
value.result.metric = "hps"; value.result.hps = 8000; value.result.dps = nil
value.result.healing = {raidDeaths=0,unhealedPerSecond=100,secondsBelow35=30,secondsOom=2,
    playerDeaths=0.01,rawHps=10000,overhealPercent=20,ignored="not saved"}
local equipment = copy(value.equipment); equipment[16].gems[1] = 40117
value.advice = {version=2,scope="upgrades",profileKey=assert(P.ProfileKey(profile)),
    assumptions=P.JSONArray({"Fixed incoming damage and co-healers; effective HPS can saturate."}),
    comparisons=P.JSONArray({{label="Healing fixture",kind="gems",metric="hps",hps=8500,
        stdev=100,iterations=10000,equipment=equipment,healing=copy(value.result.healing)}})}
local clean, err = P.ValidateResult(value,profile)
assert(clean,tostring(err))
assert(clean.result.hps==8000 and clean.result.dps==nil and clean.result.healing.ignored==nil)
assert(clean.advice.comparisons[1].hps==8500 and clean.advice.comparisons[1].dps==nil)
local delta, percent, margin, verdict = P.AdviceComparison(clean.result,clean.advice.comparisons[1])
assert(delta==500 and percent>0 and delta>margin and verdict:find("healing model",1,true))
local worse = copy(clean.advice.comparisons[1]); worse.healing.raidDeaths=1
assert(select(4,P.AdviceComparison(clean.result,worse)):find("review survival",1,true))
P.ShowResultImport(); P.transfer.onAction(assert(P.JSONEncode(value)))
SlashCmdList.ONYXIAPVE("advice")
assert(P.body:GetText():find("simulated HPS",1,true))
assert(P.body:GetText():find("Overhealing: 20.0%",1,true))
assert(not P.body:GetText():find("simulated DPS",1,true))
assert(P.body:GetText():find("Player would-die events: 0.01/iteration",1,true))
local zero = copy(value); zero.result.hps=0
assert(P.ValidateResult(zero,profile),"Co-healers can cover all incoming damage; zero HPS is valid")
P.ShowResultImport(); P.transfer.onAction(assert(P.JSONEncode(zero)))
assert(P.body:GetText():find("baseline zero; percent unavailable",1,true))
for i, mutate in ipairs({
    function(v) v.result.metric="unknown" end,
    function(v) v.result.metric=false end,
    function(v) v.result.hps=0/0 end,
    function(v) v.result.hps=nil; v.result.dps=8000 end,
    function(v) v.result.healing=nil end,
    function(v) v.result.healing.raidDeaths=-1 end,
    function(v) v.result.healing.playerDeathChance=1.1 end,
    function(v) v.result.healing.overhealPercent=101 end,
    function(v) v.advice.comparisons[1].metric="dps"; v.advice.comparisons[1].dps=8500 end,
    function(v) v.advice.comparisons[1].healing=nil end,
    function(v) v.advice.comparisons[1].healing.secondsBelow35=math.huge end,
}) do
    local invalid=copy(value); mutate(invalid)
    assert(not P.ValidateResult(invalid,profile),"Invalid healing result accepted: " .. i)
end
-- The character's existing saved DPS history remains importable.
local old = copy(value); old.result.metric=nil; old.result.dps=9000; old.result.hps=nil
old.result.healing=nil; old.advice=nil
assert(P.ValidateResult(old,profile))
`)
		})
	}
}
