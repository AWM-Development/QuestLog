import { RuleEntryInput, RuleSetInput } from "@questlog/shared";
import { describe, expect, it } from "vitest";
import excerpts from "./__fixtures__/srd-5.1-excerpts.json";
import { SRD_RULE_SET, parseSrd } from "./srd-5.1.js";

const { entries, links } = parseSrd();
const byKey = new Map(entries.map((entry) => [entry.key, entry]));
const ofKind = (kind: string) => entries.filter((entry) => entry.kind === kind);

// Markup, spacing, the dash's spelling and each source's label for the
// higher-level paragraph are not differences in the text.
const bare = (text: string) =>
	text
		.replace(/At Higher Levels\.|Using a Higher-Level Spell Slot\./g, "")
		.replace(/^- /gm, "")
		.replace(/[*_|\s]/g, "")
		.replace(/-+/g, "-");

// The second source adds this sentence to Grappling and Shoving a Creature.
const ADDED_SENTENCE =
	"You succeed automatically if the target is incapacitated.";

describe("SRD 5.1 source data", () => {
	it("describes the built-in 2014 set", () => {
		expect(RuleSetInput.parse(SRD_RULE_SET)).toMatchObject({
			key: "srd-5.1",
			name: "D&D 5e (2014), SRD 5.1",
			kind: "built_in",
			gameSystem: "D&D 5e",
			edition: "2014",
		});
		expect(SRD_RULE_SET.creditText).toContain("System Reference Document 5.1");
	});

	it("holds one entry per rule, condition and spell, each under its own key", () => {
		expect(ofKind("rule")).toHaveLength(250);
		expect(ofKind("condition")).toHaveLength(15);
		expect(ofKind("spell")).toHaveLength(319);
		expect(byKey.size).toBe(entries.length);
		for (const entry of entries) {
			expect(entry.key.startsWith(`${entry.kind}:`)).toBe(true);
			expect(RuleEntryInput.safeParse(entry).error).toBeUndefined();
		}
	});

	it("leaves no heading in a rule's text", () => {
		expect(ofKind("rule").filter((entry) => /^\s*#/m.test(entry.text))).toEqual(
			[],
		);
	});

	it("splits Grappling out and links it to its parent and the condition", () => {
		const grappling = byKey.get("rule:melee-attacks/grappling");

		expect(grappling?.name).toBe("Grappling");
		expect(grappling?.text).toContain(
			"you can drag or carry the grappled creature",
		);
		expect(links.get("rule:melee-attacks/grappling")).toEqual(
			expect.arrayContaining(["rule:melee-attacks", "condition:grappled"]),
		);
		expect(byKey.get("rule:melee-attacks")?.text).not.toContain("grapple");
	});

	it("nests a part below the heading above it", () => {
		expect(byKey.has("rule:speed/travel-pace/travel-pace")).toBe(true);
		expect(links.get("rule:speed/travel-pace/travel-pace")).toContain(
			"rule:speed/travel-pace",
		);
	});

	it("keeps tables and lists whole and gives conditions no links", () => {
		expect(byKey.get("spell:animate-objects")?.text).toContain(
			"| Size | HP | AC | Attack | Str | Dex |\n|---|---|---|---|---|---|\n| Tiny |",
		);
		expect(byKey.get("condition:blinded")?.text).toContain(
			"sight.\n- Attack rolls",
		);
		expect(links.get("condition:paralyzed") ?? []).toEqual([]);
	});

	it("gives a spell its fields and its higher-level paragraph", () => {
		const acidArrow = byKey.get("spell:acid-arrow");

		expect(acidArrow?.fields).toEqual({
			level: 2,
			school: "Evocation",
			castingTime: "1 action",
			range: "90 feet",
			components: ["V", "S", "M"],
			material: "Powdered rhubarb leaf and an adder's stomach.",
			duration: "Instantaneous",
			concentration: false,
			ritual: false,
			classes: ["Wizard"],
		});
		expect(acidArrow?.text).toContain("\n\n**At Higher Levels.** When you");
		expect(byKey.get("spell:shield")?.fields).not.toHaveProperty("material");
	});

	const compared = Object.entries(excerpts.entries);

	it("compares at least 5 rules, 5 conditions and 10 spells", () => {
		expect(compared.length).toBeGreaterThanOrEqual(21);
	});

	it.each(compared)("%s matches the second source", (key, excerpt) => {
		const text = byKey.get(key)?.text ?? "";
		const expected =
			key === "rule:melee-attacks/grappling"
				? excerpt
						.replace(ADDED_SENTENCE, "")
						.replace("appendix ##", "appendix PH-A")
				: excerpt;

		expect(bare(text)).toBe(bare(expected));
	});

	it("differs from the second source in Grappling as recorded", () => {
		const grappling = byKey.get("rule:melee-attacks/grappling")?.text;

		expect(excerpts.entries["rule:melee-attacks/grappling"]).toContain(
			ADDED_SENTENCE,
		);
		expect(grappling).not.toContain("succeed automatically");
		expect(grappling).toContain("appendix PH-A");
	});
});
