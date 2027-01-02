import { createHash } from "node:crypto";
import type {
	RuleEntryInput,
	RuleSetInput,
	SpellFields,
} from "@questlog/shared";
import conditionsJson from "../../data/srd-5.1/5e-SRD-Conditions.json";
import rulesJson from "../../data/srd-5.1/5e-SRD-Rules.json";
import spellsJson from "../../data/srd-5.1/5e-SRD-Spells.json";

interface Named {
	name: string;
}
interface SourceRule {
	index: string;
	name: string;
	desc?: string;
	parent?: { index: string };
}
interface SourceCondition {
	index: string;
	name: string;
	desc: string[];
}
interface SourceSpell extends SourceCondition {
	higher_level?: string[];
	level: number;
	school: Named;
	casting_time: string;
	range: string;
	components: string[];
	material?: string;
	duration: string;
	concentration: boolean;
	ritual: boolean;
	classes: Named[];
}

export const SRD_RULE_SET: RuleSetInput = {
	key: "srd-5.1",
	name: "D&D 5e (2014), SRD 5.1",
	kind: "built_in",
	gameSystem: "D&D 5e",
	edition: "2014",
	creditText:
		'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.',
};

const HEADING = /^(#{1,6})\s+(.+?)\s*$/;

const slug = (heading: string) =>
	heading
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

type Kind = "rule" | "condition" | "spell";

function entry(
	kind: Kind,
	key: string,
	name: string,
	text: string,
	fields: SpellFields = {},
): RuleEntryInput {
	const otherNames: string[] = [];
	const contentHash = createHash("sha256")
		.update(JSON.stringify([kind, name, otherNames, text, fields]))
		.digest("hex");
	return { kind, key, name, otherNames, text, fields, contentHash };
}

// A blank line between two table rows or two bullets would break the table or list.
function joinLines(items: string[]): string {
	return items.reduce((text, item, i) => {
		const previous = items[i - 1] ?? "";
		const tight = ["|", "- "].some(
			(mark) => previous.startsWith(mark) && item.startsWith(mark),
		);
		return `${text}${tight ? "\n" : "\n\n"}${item}`;
	});
}

/** A rule and, as entries of their own, the parts under its headings. */
function splitRule(rule: SourceRule) {
	let current = {
		key: `rule:${rule.index}`,
		name: rule.name,
		parentKey: rule.parent && `rule:${rule.parent.index}`,
		lines: [] as string[],
	};
	const parts = [current];
	const open: { level: number; key: string }[] = [];
	const ruleKey = current.key;
	for (const line of (rule.desc ?? "").split("\n")) {
		const [, marks, name] = HEADING.exec(line) ?? [];
		if (!marks || !name) {
			current.lines.push(line);
			continue;
		}
		while ((open.at(-1)?.level ?? 0) >= marks.length) open.pop();
		const parentKey = open.at(-1)?.key ?? ruleKey;
		current = {
			key: `${parentKey}/${slug(name)}`,
			name,
			parentKey,
			lines: [],
		};
		open.push({ level: marks.length, key: current.key });
		parts.push(current);
	}
	return parts;
}

function spellFields(spell: SourceSpell): SpellFields {
	return {
		level: spell.level,
		school: spell.school.name,
		castingTime: spell.casting_time,
		range: spell.range,
		components: spell.components,
		...(spell.material ? { material: spell.material } : {}),
		duration: spell.duration,
		concentration: spell.concentration,
		ritual: spell.ritual,
		classes: spell.classes.map((c) => c.name),
	};
}

/** The 2014 rules, conditions and spells as library entries, and their links by key. */
export function parseSrd() {
	const conditions = conditionsJson as SourceCondition[];
	const entries: RuleEntryInput[] = [];
	const links = new Map<string, string[]>();
	const conditionNames = conditions.map((condition) => ({
		key: `condition:${condition.index}`,
		word: new RegExp(`\\b${condition.name}\\b`, "i"),
	}));

	const add = (added: RuleEntryInput, parentKey?: string) => {
		entries.push(added);
		const to = conditionNames
			.filter(({ word }) => word.test(added.text))
			.map(({ key }) => key);
		links.set(added.key, parentKey ? [parentKey, ...to] : to);
	};

	for (const rule of rulesJson as SourceRule[]) {
		for (const part of splitRule(rule)) {
			add(
				entry("rule", part.key, part.name, part.lines.join("\n").trim()),
				part.parentKey,
			);
		}
	}
	for (const condition of conditions) {
		entries.push(
			entry(
				"condition",
				`condition:${condition.index}`,
				condition.name,
				joinLines(condition.desc),
			),
		);
	}
	for (const spell of spellsJson as SourceSpell[]) {
		const higher = spell.higher_level?.length
			? [`**At Higher Levels.** ${joinLines(spell.higher_level)}`]
			: [];
		add(
			entry(
				"spell",
				`spell:${spell.index}`,
				spell.name,
				joinLines([...spell.desc, ...higher]),
				spellFields(spell),
			),
		);
	}

	return { entries, links };
}
