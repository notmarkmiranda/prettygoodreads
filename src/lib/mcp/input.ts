/** Checks on tool inputs; a bad value is a 'bad_input' McpError, never a guess. */
import type { ISODate } from '../progress.ts';
import { McpFailure } from './errors.ts';

export type Input = Record<string, unknown> | undefined;

export function optInt(
	input: Input,
	name: string,
	min: number,
	max: number,
	fallback: number
): number {
	const v = input?.[name];
	if (v === undefined || v === null) return fallback;
	if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
		throw new McpFailure('bad_input', `${name} must be a whole number from ${min} to ${max}.`);
	}
	return v;
}

export function optDate(input: Input, name: string): ISODate | null {
	const v = input?.[name];
	if (v === undefined || v === null) return null;
	if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
		throw new McpFailure('bad_input', `${name} must be a date like 2026-01-31.`);
	}
	return v;
}

export function optString(input: Input, name: string, maxLength: number): string | null {
	const v = input?.[name];
	if (v === undefined || v === null) return null;
	if (typeof v !== 'string' || v.length > maxLength) {
		throw new McpFailure('bad_input', `${name} must be text of at most ${maxLength} characters.`);
	}
	const t = v.trim();
	return t || null;
}
