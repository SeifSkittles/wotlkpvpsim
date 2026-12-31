import type { IndividualSimUI } from '../individual_sim_ui';
import { addonComparisonMargin95 } from '../addon_advisor';
import { AddonAdviceOptions, addonAdviceSettingsMatch, runAddonAdvice } from '../addon_advisor_runner';
import { AddonAdviceResult, addonResultScore } from '../addon_bridge';
import { ItemSlot, Spec } from '../proto/common';
import { slotNames } from '../proto_utils/names';
import { isHealingSpec } from '../proto_utils/utils';
import { SimCancelledError } from '../worker_pool';
import { BaseModal } from './base_modal';

/** Metric-aware presentation shared by the modal and its protocol regression tests. */
export function addonAdvicePresentation(payload: AddonAdviceResult) {
	const metric = payload.result.metric || 'dps', label = metric.toUpperCase();
	const baseline = addonResultScore(payload.result);
	const diagnostics = (healing: typeof payload.result.healing) => healing
		? `Raid would-die events ${healing.raidDeaths.toFixed(2)}${healing.playerDeaths === undefined ? '' : `; player would-die events ${healing.playerDeaths.toFixed(2)}`}; unhealed ${healing.unhealedPerSecond.toFixed(1)}/s; below 35% ${healing.secondsBelow35.toFixed(1)}s; OOM ${healing.secondsOom.toFixed(1)}s${healing.overhealPercent === undefined ? '' : `; overheal ${healing.overhealPercent.toFixed(1)}%`}`
		: 'Healing diagnostics unavailable; review the full simulation results.';
	return {
		label, baseline: `${payload.character.name}: current gear ${baseline.toFixed(1)} ${label}. ${payload.result.iterations.toLocaleString()} iterations per setup. These are modeled results under your reviewed raid settings.`,
		caution: metric === 'hps'
			? 'Effective HPS excludes overheal and includes effective absorbs. Rankings depend on the selected damage pattern and healer team. Review survival, mana and overheal; a higher HPS score alone does not establish better gear.'
			: undefined,
		healingSummary: metric === 'hps' ? diagnostics(payload.result.healing) : undefined,
		columns: ['Alternative', label, 'Change ± margin', 'Result', ...(metric === 'hps' ? ['Healing diagnostics (mean)'] : [])],
		rows: payload.advice.comparisons.map(candidate => {
			if ((candidate.metric || 'dps') !== metric) throw new Error('Advice contains different comparison metrics. Run advice again.');
			const value = addonResultScore(candidate), delta = value - baseline, margin = addonComparisonMargin95(payload.result, candidate);
			const percent = baseline > 0 ? `${(100 * delta / baseline).toFixed(2)}%` : 'baseline is zero';
			return { source: candidate.source, cells: [candidate.label, value.toFixed(1), `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} ± ${margin.toFixed(1)} (${percent})`,
				delta > margin ? (metric === 'hps' ? 'Higher modeled HPS; review survival' : 'Possible improvement')
					: delta < -margin ? `Likely lower ${label}` : 'Inconclusive',
				...(metric === 'hps' ? [diagnostics(candidate.healing)] : [])] };
		}),
	};
}

export function addAddonAdvisorAction(simUI: IndividualSimUI<Spec>) {
	let running: AbortController | null = null;
	const start = async (options: AddonAdviceOptions) => {
		if (running || !simUI.addonCharacterProfile) return;
		const abort = new AbortController();
		running = abort;
		simUI.setActionsDisabled(true);
		button.disabled = false;
		button.classList.replace('btn-primary', 'btn-danger');
		button.textContent = 'Stop advice — preparing comparisons…';
		try {
			const complete = await runAddonAdvice(simUI.sim, simUI.player, simUI.addonCharacterProfile, abort.signal, label => {
				if (!abort.signal.aborted) button.textContent = `Stop advice — ${label}`;
			}, options);
			simUI.addonAdvice = complete;
			new AddonAdviceModal(simUI, complete.payload);
		} catch (error) {
			if (!(error instanceof SimCancelledError) && !abort.signal.aborted) alert(error instanceof Error ? error.message : String(error));
		} finally {
			running = null;
			button.classList.replace('btn-danger', 'btn-primary');
			button.textContent = 'Addon Gear Advice';
			simUI.setActionsDisabled(false);
		}
	};
	const button = simUI.addAction('Addon Gear Advice', 'addon-advisor-action', () => {
		if (running) { simUI.sim.cancelSims(running); button.disabled = true; button.textContent = 'Stopping advice…'; return; }
		if (!simUI.addonCharacterProfile) { alert('First import your current character: /opve export in WoW, then Import > Onyxia PvE Addon here. Review rotation, buffs, consumables and encounter before running advice.'); return; }
		new AddonAdviceSetupModal(simUI, start);
	});
	button.title = 'Compare gear or enchants for a slot, or gem strategies, using actual simulations of your imported character.';
}

class AddonAdviceSetupModal extends BaseModal {
	constructor(simUI: IndividualSimUI<Spec>, start: (options: AddonAdviceOptions) => Promise<void>) {
		super(simUI.rootElem, 'addon-advice-setup', { title: 'Choose upgrades to compare', footer: true });
		const p = document.createElement('p');
		p.textContent = 'Compare alternatives to your current equipped build. Review raid buffs, rotation and encounter first. Set the phase to content available on your realm; database sources do not guarantee Warmane availability.';
		this.body.appendChild(p);
		if (isHealingSpec(simUI.player.spec)) {
			const healing = document.createElement('p');
			healing.textContent = 'Healing comparisons rank effective HPS under your configured raid damage and co-healer team. Review the Healing Encounter settings, then compare deaths, mana and overheal alongside HPS. These rankings do not establish universal best gear.';
			this.body.appendChild(healing);
		}
		const field = (name: string, input: HTMLElement) => { const label = document.createElement('label'); label.className = 'd-block mb-3'; label.append(document.createTextNode(name)); input.classList.add('form-control'); label.appendChild(input); this.body.appendChild(label); };
		const select = (values: [string, string][]) => { const s = document.createElement('select'); for (const [value, name] of values) { const option = document.createElement('option'); option.value = value; option.textContent = name; s.appendChild(option); } return s; };
		const kind = select([['gear', 'Gear upgrades'], ['enchant', 'Enchants'], ['gems', 'Gem strategies']]); field('Compare', kind);
		const slot = select([...slotNames].filter(([s]) => simUI.player.getGear().getEquippedItem(s)).map(([s, name]) => [String(s), name])); field('Equipment slot', slot);
		const phase = select([1, 2, 3, 4, 5].map(n => [String(n), `Phase ${n}`])); phase.value = String(simUI.sim.getPhase()); field('Maximum content phase', phase);
		const min = document.createElement('input'); min.type = 'number'; min.min = '0'; min.max = '300'; min.value = '200'; field('Minimum item level (gear only)', min);
		const name = document.createElement('input'); name.type = 'text'; name.maxLength = 100; name.placeholder = 'Optional: item or enchant name'; field('Name contains', name);
		const update = () => { slot.disabled = kind.value === 'gems'; min.disabled = kind.value !== 'gear'; }; kind.addEventListener('change', update); update();
		const note = document.createElement('p'); note.textContent = 'Up to 120 compatible alternatives can be compared. Larger pools use 1,000-iteration screening, then independently rerun the top eight at 10,000+ iterations. Screening is noisy. Each recommendation is a separate change; gains are not additive. Gear keeps compatible existing gems/enchants and leaves new empty sockets unfilled. Weapon comparisons keep the current weapon type and hand category.'; this.body.appendChild(note);
		const run = document.createElement('button'); run.className = 'btn btn-primary'; run.textContent = 'Compare upgrades'; this.footer!.appendChild(run);
		run.addEventListener('click', () => { this.close(); void start({ kind: kind.value as AddonAdviceOptions['kind'], slot: Number(slot.value) as ItemSlot, minItemLevel: Number(min.value), phase: Number(phase.value), nameFilter: name.value }); });
	}
}

export class AddonAdviceModal extends BaseModal {
	constructor(simUI: IndividualSimUI<Spec>, payload: AddonAdviceResult) {
		super(simUI.rootElem, 'addon-advice', { title: 'Addon Gear Advice', footer: true, scrollContents: true });
		const presentation = addonAdvicePresentation(payload);
		const paragraph = (value: string) => { const p = document.createElement('p'); p.textContent = value; this.body.appendChild(p); };
		paragraph(presentation.baseline);
		if (presentation.caution) paragraph(presentation.caution);
		if (presentation.healingSummary) paragraph(presentation.healingSummary);
		paragraph('Positive differences inside the approximate 95% margin are inconclusive. Screening multiple options can overstate a winner; rerun close choices before spending gold. Each alternative is compared separately to current gear.');
		payload.advice.assumptions.slice(0, 3).forEach(paragraph);
		const table = document.createElement('table');
		table.className = 'table table-sm';
		const header = document.createElement('thead'), headings = document.createElement('tr');
		for (const name of presentation.columns) { const cell = document.createElement('th'); cell.textContent = name; headings.appendChild(cell); }
		header.appendChild(headings); table.appendChild(header);
		const tbody = document.createElement('tbody'); table.appendChild(tbody); this.body.appendChild(table);
		for (const candidate of presentation.rows) {
			const row = document.createElement('tr');
			for (const value of candidate.cells) {
				const cell = document.createElement('td'); cell.textContent = value; row.appendChild(cell);
			}
			tbody.appendChild(row);
			if (candidate.source) { const source = document.createElement('tr'), cell = document.createElement('td'); cell.colSpan = presentation.columns.length; cell.textContent = candidate.source; source.appendChild(cell); tbody.appendChild(source); }
		}
		paragraph('Copy the advice below, then paste it into /opve import in WoW. Open /opve advice for exact gear, enchant and socket changes. If you change your build, export and compare again.');
		const output = document.createElement('textarea');
		output.className = 'form-control'; output.rows = 5; output.readOnly = true; output.spellcheck = false;
		output.value = JSON.stringify(payload); this.body.appendChild(output);
		const copy = document.createElement('button'); copy.className = 'btn btn-primary'; copy.textContent = 'Copy Advice JSON'; this.footer!.appendChild(copy);
		const current = () => !!simUI.addonAdvice && simUI.addonAdvice.payload === payload && addonAdviceSettingsMatch(simUI.sim, simUI.addonAdvice.request);
		const checkFreshness = () => {
			if (!current()) { output.value = ''; output.placeholder = 'Settings changed. Run Addon Gear Advice again.'; copy.disabled = true; }
		};
		const subscription = simUI.changeEmitter.on(checkFreshness);
		this.addOnDisposeCallback(() => subscription.dispose());
		copy.addEventListener('click', async () => {
			if (!current()) { checkFreshness(); alert('Settings changed since this comparison. Run Addon Gear Advice again before exporting.'); return; }
			try {
				await navigator.clipboard.writeText(output.value); copy.textContent = 'Copied — paste into /opve import';
			} catch {
				output.focus(); output.select();
				copy.textContent = 'Text selected — press Ctrl+C';
			}
		});
		// A manual copy stays possible on clients without clipboard permission. The
		// addon independently verifies the captured build when the text is imported.
	}
}
