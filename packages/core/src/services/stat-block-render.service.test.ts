import { sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { createTestDb } from "../db/test-helpers.js";
import { campaignService } from "./campaign.service.js";
import { entityService } from "./entity.service.js";
import { statBlockRenderService } from "./stat-block-render.service.js";
import { statBlockTemplateService } from "./stat-block-template.service.js";

const { db, close } = createTestDb();

const TEMPLATE = `<!DOCTYPE html>
<html>
<head>
	<title>Stat block</title>
	<style>h1 { color: red; }</style>
</head>
<body>
	<!-- layout note, not for output -->
	<script>console.log("never");</script>
	<h1>{{name}}</h1>
	<p><em>{{summary}}</em></p>
	<p>{{description}}</p>
	<div><strong>Armor Class</strong> {{armorClass}}<br>
		<b>Hit Points</b> {{hitPoints}}<br/>
		<b>Speed </b>{{speedText}} (walk {{speed.walk}})</div>
	<table>
		<tr><th>STR</th><th>DEX</th><th>CON</th><th>INT</th><th>WIS</th><th>CHA</th></tr>
		<tr><td>{{strength}}</td><td>{{dexterity}}</td><td>{{constitution}}</td><td>{{intelligence}}</td><td>{{wisdom}}</td><td>{{charisma}}</td></tr>
	</table>
	<p>Saves{{#each saves}} {{@key}} +{{this}}{{/each}}</p>
	<p>Skills{{#each skills}} {{@key}} +{{this}}{{/each}}</p>
	<p>Resistances:{{#each resistances}} {{this}}{{/each}}</p>
	<p>Immunities:{{#each immunities}} {{this}}{{/each}}</p>
	<p>Senses:{{#each senses}} {{this}}{{/each}}</p>
	<p>Languages:{{#each languages}} {{this}}{{/each}}</p>
	<p><span class="cr">CR&nbsp;{{challengeRating}}</span> <i>({{xp}} XP)</i></p>


	<br><br><br>
	<h2> Traits </h2>
	{{#each traits}}
		<p><strong><em>{{name}}.</em></strong> {{description}}</p>
	{{/each}}
	<h6>Actions</h6>
	<ul>
		{{#each actions}}
			<li><p><b>{{name}}.</b> {{description}}</p></li>
		{{/each}}
	</ul>
</body>
</html>`;

const EXPECTED = `# Ashfang
*A young "cinder" drake*
Guards the dragon's hoard & its eggs = \`mine\`.
**Armor Class** 15
**Hit Points** 52
**Speed** 30 ft., fly 60 ft., swim 20 ft. (walk 30)
STR DEX CON INT WIS CHA
17 14 15 8 11 10
Saves dex +4
Skills stealth +5 perception +3
Resistances: cold
Immunities: fire poison
Senses: darkvision 60 ft.
Languages: Draconic
CR 1/4 *(50 XP)*

## Traits
***Ember Hide.*** Melee attackers take 2 fire damage.
***Trickster.*** &lt;script&gt;alert('x')&lt;/script&gt;
###### Actions
- **Bite.** +5 to hit, 1d10 + 3 piercing.
- **Tail.** +5 to hit.`;

const MONSTER = {
	type: "monster" as const,
	name: "Ashfang",
	description: "Guards the dragon's hoard & its eggs = `mine`.",
	dmNotes: "Actually the baron in disguise.",
	armorClass: 15,
	hitPoints: 52,
	speed: { fly: 60, walk: 30, swim: 20 },
	strength: 17,
	dexterity: 14,
	constitution: 15,
	intelligence: 8,
	wisdom: 11,
	charisma: 10,
	challengeRating: 0.25,
	xp: 50,
	traits: [
		{
			name: "Ember Hide",
			description: "Melee attackers take 2 fire damage.",
		},
		{ name: "Trickster", description: "<script>alert('x')</script>" },
	],
	actions: [
		{ name: "Bite", description: "+5 to hit, 1d10 + 3 piercing." },
		{ name: "Tail", description: "+5 to hit." },
	],
	saves: { dex: 4 },
	skills: { stealth: 5, perception: 3 },
	resistances: ["cold"],
	immunities: ["fire", "poison"],
	senses: ["darkvision 60 ft."],
	languages: ["Draconic"],
};

afterAll(async () => {
	await close();
});

describe("statBlockRenderService", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	async function monster(overrides: Record<string, unknown> = {}) {
		const entity = await entityService.create(db, {
			campaignId,
			...MONSTER,
			...overrides,
		});
		// No create input takes a summary.
		return { ...entity, summary: 'A young "cinder" drake' };
	}

	async function selectTemplate(name: string, html: string) {
		const template = await statBlockTemplateService.create(db, { name, html });
		await campaignService.setStatBlockTemplate(db, campaignId, template.id);
	}

	describe("renderMarkdown", () => {
		it("renders a full monster through every placeholder category", async () => {
			const entity = await monster();

			expect(statBlockRenderService.renderMarkdown(TEMPLATE, entity)).toBe(
				EXPECTED,
			);
		});

		it("renders unset fields and empty emphasis as nothing", async () => {
			const entity = await monster({ description: undefined });

			expect(
				statBlockRenderService.renderMarkdown(
					"<p>A</p><p><em>{{description}}</em></p>{{#each nothing}}x{{/each}}<p>B</p>",
					entity,
				),
			).toBe("A\nB");
		});

		it.each([
			"<strong><em>{{summary}}</em></strong>x",
			"<em><strong> <em>{{summary}}</em> </strong></em>x",
		])("leaves no asterisks from nested empty emphasis: %s", async (html) => {
			const entity = { ...(await monster()), summary: null };

			expect(statBlockRenderService.renderMarkdown(html, entity)).toBe("x");
		});

		it.each([
			["<ul><li></li></ul><p>after</p>", "after"],
			["<ul><li> {{description}} </li></ul><p>after</p>", "after"],
			[
				"<ul><li><strong><em>{{description}}</em></strong></li></ul><p>after</p>",
				"after",
			],
			["<ul><li><p>{{description}}</p></li></ul><p>after</p>", "after"],
			["<ul><li><ul><li></li></ul></li></ul><p>after</p>", "after"],
			["<ul><li><p>text</p></li></ul>", "- text"],
			["<ul><li>a<li><p>b</p></ul><p>after</p>", "- a\n- b\nafter"],
		])("drops an empty list item: %s", async (html, text) => {
			const entity = await monster({ description: undefined });

			expect(statBlockRenderService.renderMarkdown(html, entity)).toBe(text);
		});

		const PARAGRAPHS = "First.\n\n- one\r\n- two\rLast.";
		const KEPT = "First.\n\n- one\n- two\nLast.";

		it.each([
			["a description", "<p>{{description}}</p>"],
			["a raw description", "<p>{{{description}}}</p>"],
			[
				"a trait's description",
				"{{#each traits}}<p>{{description}}</p>{{/each}}",
			],
		])("keeps the line breaks in %s", async (_label, html) => {
			const entity = await monster({
				description: PARAGRAPHS,
				traits: [{ name: "Ember Hide", description: PARAGRAPHS }],
			});

			expect(statBlockRenderService.renderMarkdown(html, entity)).toBe(KEPT);
		});

		it("still reads a line break in the template as a space", async () => {
			const entity = await monster({ description: "a\nb" });

			expect(
				statBlockRenderService.renderMarkdown(
					"<p>one\r\ntwo\n{{description}}</p>",
					entity,
				),
			).toBe("one two a\nb");
		});

		it.each([
			"<p><em>{{description}}</em></p>",
			"<p><strong>{{description}}</strong></p>",
			"<p><strong><em>{{description}}</em></strong></p>",
			"<p><em>{{summary}}</em></p>",
		])(
			"reads a value's line breaks as spaces in emphasis: %s",
			async (html) => {
				const description = "one\n\ntwo";
				const entity = {
					...(await monster({ description })),
					summary: description,
				};

				expect(statBlockRenderService.renderMarkdown(html, entity)).toMatch(
					/^(\*+)one two\1$/,
				);
			},
		);

		it("keeps the line breaks after emphasis closes", async () => {
			const entity = await monster({ description: "one\ntwo" });

			expect(
				statBlockRenderService.renderMarkdown(
					"</i><em><b>{{description}}</b> {{description}}</em> {{description}}",
					entity,
				),
			).toBe("****one two** one two* one\ntwo");
		});

		it.each([
			["<ul>\n  <li>\n    <p>text</p>\n  </li>\n</ul>", "- text"],
			["<ul>\n<li>\nBite\n</li>\n<li>\nClaw\n</li>\n</ul>", "- Bite\n- Claw"],
			["<ul>\n<li>\n</li>\n</ul>\n<p>after</p>", "after"],
			["<p><em>\nrumour\n</em></p>", "*rumour*"],
			["<table>\n<tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</table>", "1 2"],
		])(
			"collapses the source line breaks of an HTML value: %j",
			async (description, text) => {
				const entity = await monster({ description });

				expect(
					statBlockRenderService.renderMarkdown(
						"<div>{{{description}}}</div>",
						entity,
					),
				).toBe(text);
			},
		);

		it.each([
			["Speed:{{description}}ft", " 5 ", "Speed: 5 ft"],
			["a{{description}}b", "\nx\r\n", "a x b"],
			["{{#each senses}}{{this}}{{/each}}", "", "a b c"],
		])(
			"leaves the ends of a value as they are: %s",
			async (html, description, text) => {
				const entity = await monster({
					description,
					senses: ["a ", "b\n", "c"],
				});

				expect(statBlockRenderService.renderMarkdown(html, entity)).toBe(text);
			},
		);

		it.each([
			["<p>x <em>{{description}}</em> y</p>", "\r\ntext\n\n", "x *text* y"],
			[
				"<ul><li><b>{{description}}</b></li></ul>",
				" \n text \n ",
				"- **text**",
			],
			["<h2>{{description}}</h2>", "\ntext", "## text"],
			["<p><em>{{description}}</em>x</p>", "\n\n", "x"],
		])(
			"reads breaks around a value as spaces: %s",
			async (html, description, text) => {
				const entity = await monster({ description });

				expect(statBlockRenderService.renderMarkdown(html, entity)).toBe(text);
			},
		);

		it("renders nothing for the log helper, which would write to stdout", async () => {
			const entity = await monster();
			const info = vi.spyOn(console, "info");
			const log = vi.spyOn(console, "log");

			expect(
				statBlockRenderService.renderMarkdown('a{{log "x"}}b', entity),
			).toBe("ab");
			expect(info).not.toHaveBeenCalled();
			expect(log).not.toHaveBeenCalled();
		});
	});

	describe("buildRenderContext", () => {
		it.each([
			[0.125, "1/8"],
			[0.25, "1/4"],
			[0.5, "1/2"],
			[0, "0"],
			[5, "5"],
		])("formats challenge rating %s as %s", async (rating, shown) => {
			const entity = await monster({ challengeRating: rating });

			expect(
				statBlockRenderService.buildRenderContext(entity).challengeRating,
			).toBe(shown);
		});

		it("keeps speed raw beside the joined text", async () => {
			const context = statBlockRenderService.buildRenderContext(
				await monster(),
			);

			expect(context.speed).toEqual(MONSTER.speed);
			expect(context.speedText).toBe("30 ft., fly 60 ft., swim 20 ft.");
		});

		it("never carries dmNotes", async () => {
			const context = statBlockRenderService.buildRenderContext(
				await monster(),
			);

			expect(context).not.toHaveProperty("dmNotes");
			expect(JSON.stringify(context)).not.toContain(MONSTER.dmNotes);
		});
	});

	describe("renderForEntity", () => {
		const render = async (overrides: Record<string, unknown> = {}) =>
			statBlockRenderService.renderForEntity(
				db,
				campaignId,
				await monster(overrides),
			);

		it("renders with the campaign's selected template", async () => {
			await selectTemplate("Compact", "<h1>{{name}}</h1>");

			await expect(render()).resolves.toEqual({ text: "# Ashfang" });
		});

		it("is null with no template selected", async () => {
			await expect(render()).resolves.toBeNull();
		});

		it.each([
			["a non-monster", { type: "npc" }],
			["a monster with no armor class", { armorClass: undefined }],
			["a monster with no hit points", { hitPoints: undefined }],
		])("is null for %s", async (_label, overrides) => {
			await selectTemplate("Compact", "<h1>{{name}}</h1>");

			await expect(render(overrides)).resolves.toBeNull();
		});

		it.each([
			["compile", "{{#each traits}}"],
			["run", "{{> missing}}"],
		])("says which template failed when it can't %s", async (_stage, html) => {
			await selectTemplate("Broken", html);

			const result = await render();

			expect(result?.text).toMatch(
				/^The stat block template "Broken" couldn't be rendered: \S[^\n]*$/,
			);
		});
	});
});
