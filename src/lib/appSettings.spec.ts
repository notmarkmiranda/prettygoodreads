import { describe, expect, it } from 'vitest';
import {
	appSettingsProblem,
	DEFAULT_APP_SETTINGS,
	toAppSettings,
	UNREADABLE_APP_SETTINGS
} from './appSettings.ts';

describe('toAppSettings', () => {
	it('reads a row, numbers as strings included', () => {
		expect(
			toAppSettings({
				id: true,
				ai_enabled: true,
				pick_swap_days: '10',
				pick_cooldown_days: 30,
				recap_cutoff_month: 12,
				recap_cutoff_day: '20'
			})
		).toEqual({
			ai_enabled: true,
			pick_swap_days: 10,
			pick_cooldown_days: 30,
			recap_cutoff_month: 12,
			recap_cutoff_day: 20
		});
	});

	it('AI is on only when the row says true', () => {
		expect(toAppSettings({ ai_enabled: 'true' }).ai_enabled).toBe(false);
		expect(toAppSettings({}).ai_enabled).toBe(false);
		expect(toAppSettings({}).pick_swap_days).toBe(14);
	});

	it('an unreadable row means AI off', () => {
		expect(UNREADABLE_APP_SETTINGS.ai_enabled).toBe(false);
		expect(DEFAULT_APP_SETTINGS.ai_enabled).toBe(true);
	});
});

describe('appSettingsProblem', () => {
	const ok = DEFAULT_APP_SETTINGS;
	it('accepts the defaults and the edges', () => {
		expect(appSettingsProblem(ok)).toBeNull();
		expect(appSettingsProblem({ ...ok, pick_swap_days: 1, pick_cooldown_days: 0 })).toBeNull();
		expect(appSettingsProblem({ ...ok, pick_swap_days: 90, pick_cooldown_days: 365 })).toBeNull();
		expect(appSettingsProblem({ ...ok, recap_cutoff_month: 2, recap_cutoff_day: 29 })).toBeNull();
	});

	it('refuses what the table would refuse', () => {
		expect(appSettingsProblem({ ...ok, pick_swap_days: 0 })).toMatch(/1 to 90/);
		expect(appSettingsProblem({ ...ok, pick_swap_days: 2.5 })).toMatch(/1 to 90/);
		expect(appSettingsProblem({ ...ok, pick_cooldown_days: 366 })).toMatch(/0 to 365/);
		expect(appSettingsProblem({ ...ok, recap_cutoff_month: 13 })).toMatch(/month/);
		expect(appSettingsProblem({ ...ok, recap_cutoff_day: 0 })).toMatch(/1 to 31/);
		expect(appSettingsProblem({ ...ok, recap_cutoff_month: 11, recap_cutoff_day: 31 })).toMatch(
			/1 to 30/
		);
	});
});
