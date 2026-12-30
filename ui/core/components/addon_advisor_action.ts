import type { IndividualSimUI } from '../individual_sim_ui';
import { addonComparisonMargin95 } from '../addon_advisor';
import { addonAdviceSettingsMatch, runAddonAdvice } from '../addon_advisor_runner';
import { AddonAdviceResult } from '../addon_bridge';
import { Spec } from '../proto/common';
import { SimCancelledError } from '../worker_pool';
import { BaseModal } from './base_modal';

export function addAddonAdvisorAction(simUI: IndividualSimUI<Spec>) {
	let running: AbortController | null = null;
	const button = simUI.addAction('Addon Gear Advice', 'addon-advisor-action', async () => {
		if (running) { simUI.sim.cancelSims(running); button.disabled = true; button.textContent = 'Stopping advice…'; return; }
		if (!simUI.addonCharacterProfile) { alert('First import your current character: /opve export in WoW, then Import > Onyxia PvE Addon here. Review rotation, buffs, consumables and encounter before running advice.'); return; }
		const abort = new AbortController();
		running = abort;
		simUI.setActionsDisabled(true);
		button.disabled = false;
		button.classList.replace('btn-primary', 'btn-danger');
		button.textContent = 'Stop advice — preparing comparisons…';
		try {
			const complete = await runAddonAdvice(simUI.sim, simUI.player, simUI.addonCharacterProfile, abort.signal, label => {
				if (!abort.signal.aborted) button.textContent = `Stop advice — ${label}`;
			});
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
	});
	button.title = 'Import /opve gear, review raid settings, then compare safe gem strategies with full simulations (10,000+ iterations each).';
}

export class AddonAdviceModal extends BaseModal {
	constructor(simUI: IndividualSimUI<Spec>, payload: AddonAdviceResult) {
		super(simUI.rootElem, 'addon-advice', { title: 'Addon Gear Advice', footer: true, scrollContents: true });
		const paragraph = (value: string) => { const p = document.createElement('p'); p.textContent = value; this.body.appendChild(p); };
		paragraph(`${payload.character.name}: current gear ${payload.result.dps.toFixed(1)} DPS. ${payload.result.iterations.toLocaleString()} iterations per setup. These are modeled results under your reviewed raid settings.`);
		paragraph('Only the listed gem combinations were tested. Positive differences inside the approximate 95% margin are inconclusive. Screening multiple options can overstate a winner; rerun close choices before spending gold.');
		const table = document.createElement('table');
		table.className = 'table table-sm';
		table.innerHTML = '<thead><tr><th>Gem setup</th><th>DPS</th><th>Change ± margin</th><th>Result</th></tr></thead>';
		const tbody = document.createElement('tbody'); table.appendChild(tbody); this.body.appendChild(table);
		for (const candidate of payload.advice.comparisons) {
			const delta = candidate.dps - payload.result.dps, margin = addonComparisonMargin95(payload.result, candidate);
			const row = document.createElement('tr');
			for (const value of [candidate.label, candidate.dps.toFixed(1), `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} ± ${margin.toFixed(1)} (${(100 * delta / payload.result.dps).toFixed(2)}%)`,
				delta > margin ? 'Possible improvement' : delta < -margin ? 'Likely lower DPS' : 'Inconclusive']) {
				const cell = document.createElement('td'); cell.textContent = value; row.appendChild(cell);
			}
			tbody.appendChild(row);
		}
		paragraph('Copy the advice below, then paste it into /opve import in WoW. Open /opve advice for exact slot/socket changes. If you change your build, export and compare again.');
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
