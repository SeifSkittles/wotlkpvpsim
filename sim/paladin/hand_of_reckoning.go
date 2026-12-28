package paladin

func (paladin *Paladin) registerHandOfReckoningSpell() {
	// This backport deliberately disables Hand of Reckoning as a damage action.
	// Keep the registration hook without the unreachable Classic glyph-based
	// implementation that previously followed an unconditional return.
}
