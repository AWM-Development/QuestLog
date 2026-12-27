import Handlebars from "handlebars";
import type { Database } from "../db/index.js";
import type { entities } from "../db/schema/index.js";
import { campaignService } from "./campaign.service.js";
import { statBlockTemplateService } from "./stat-block-template.service.js";

type Entity = typeof entities.$inferSelect;

// Templates are DM-authored in a single-user app (G-036), so their bodies are
// not sanitised; Handlebars escapes the placeholder values.
const handlebars = Handlebars.create();
// Stdio MCP: see Docs/implementation-notes.d/T-177.md.
handlebars.registerHelper("log", () => "");

const FRACTIONS: Record<number, string> = {
	0.125: "1/8",
	0.25: "1/4",
	0.5: "1/2",
};

function formatSpeed(speed: Record<string, number> | null) {
	return Object.entries(speed ?? {})
		.sort(([a], [b]) => Number(b === "walk") - Number(a === "walk"))
		.map(([mode, feet]) =>
			mode === "walk" ? `${feet} ft.` : `${mode} ${feet} ft.`,
		)
		.join(", ");
}

// Stand-ins for what a tag leaves behind, resolved once all tags are gone.
const BLOCK_EDGE = "\uE001";
const BULLET = "\uE002";
const OPEN = "\uE003";
const CLOSE = "\uE004";
const ITEM_END = "\uE005";
const LINE_BREAK = "\uE006";

const TAG = /<(\/?)([a-z][a-z0-9-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

const BLOCK_TAGS =
	/^(address|article|aside|blockquote|body|caption|dd|div|dl|dt|figure|footer|header|html|li|main|nav|ol|p|pre|section|table|tbody|tfoot|thead|tr|ul)$/;

function markFor(closing: boolean, tag: string) {
	if (tag === "br" || tag === "hr") return "\n";
	if (tag === "strong" || tag === "b") return `${closing ? CLOSE : OPEN}**`;
	if (tag === "em" || tag === "i") return `${closing ? CLOSE : OPEN}*`;
	// Adjacent cells would otherwise run together ("1714").
	if (tag === "td" || tag === "th") return closing ? " " : "";
	const heading = /^h([1-6])$/.exec(tag);
	if (heading && !closing) {
		return `${BLOCK_EDGE}${"#".repeat(Number(heading[1]))} `;
	}
	if (tag === "li") return closing ? ITEM_END : `${BLOCK_EDGE}${BULLET}`;
	return heading || BLOCK_TAGS.test(tag) ? BLOCK_EDGE : "";
}

// No `&lt;` or `&gt;`: see Docs/implementation-notes.d/T-177.md.
const ENTITIES: Record<string, string> = {
	amp: "&",
	quot: '"',
	apos: "'",
	nbsp: " ",
	"#39": "'",
	"#x27": "'",
	"#x60": "`",
	"#x3D": "=",
	"#160": " ",
};

/** Marks the breaks between a plain-text value's words, which would otherwise collapse with the template's. */
function markLineBreaks(value: unknown): unknown {
	if (typeof value === "string") {
		// An HTML value is markup: its line breaks are source layout.
		if (value.search(TAG) !== -1) return value;
		// Those at either end stay: they would split emphasis or a bullet from its text.
		return value.replace(/\S[\s\S]*\S/, (text) =>
			text.replace(/\r\n|\r|\n/g, LINE_BREAK),
		);
	}
	if (Array.isArray(value)) return value.map(markLineBreaks);
	if (value === null || typeof value !== "object") return value;
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => [key, markLineBreaks(item)]),
	);
}

// Markdown emphasis can't span a blank line, so a value's breaks inside it are spaces.
function resolveLineBreaks(text: string) {
	let depth = 0;
	return text.replace(/[\uE003\uE004\uE006]/g, (mark) => {
		if (mark === LINE_BREAK) return depth > 0 ? " " : "\n";
		depth = mark === OPEN ? depth + 1 : Math.max(0, depth - 1);
		return mark;
	});
}

function htmlToText(html: string) {
	const marked = html
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, "")
		.replace(/<![^>]*>/g, "")
		// As in HTML, source layout is only a space.
		.replace(/[ \t\r\n\f]+/g, " ")
		.replace(TAG, (_match, slash: string, tag: string) =>
			markFor(slash === "/", tag.toLowerCase()),
		);
	let text = resolveLineBreaks(marked);
	// Dropping one empty pair or item can leave the one around it empty.
	let previous: string;
	do {
		previous = text;
		text = text
			// Emphasis around nothing (an unset field) leaves no asterisks.
			.replace(/\uE003(\*+) *\uE004\1/g, "")
			// An item with nothing in it would take the next block's text.
			.replace(/\uE002[ \uE001]*\uE005/g, BLOCK_EDGE);
	} while (text !== previous);
	return (
		text
			.replaceAll(ITEM_END, BLOCK_EDGE)
			// Spaces inside emphasis would stop it being markdown.
			.replace(/(\uE003\*+) +/g, " $1")
			.replace(/ +(\uE004\*+)/g, "$1 ")
			.replace(/[\uE003\uE004]/g, "")
			.replace(/ {2,}/g, " ")
			.replace(/\uE002[ \uE001]*/g, "\uE002")
			// Adjacent block edges are one break; each `<br>` among them counts.
			.replace(/ *[\n\uE001][ \n\uE001]*/g, (run) =>
				"\n".repeat(Math.max(1, run.split("\n").length - 1)),
			)
			.replace(/\uE002/g, "- ")
			.replace(/\n{3,}/g, "\n\n")
			.trim()
			.replace(/&(#?\w+);/g, (match, name: string) => ENTITIES[name] ?? match)
	);
}

export const statBlockRenderService = {
	/** What a template can interpolate. Picked field by field: see Docs/implementation-notes.d/T-177.md. */
	buildRenderContext(entity: Entity) {
		const { challengeRating } = entity;
		return {
			name: entity.name,
			summary: entity.summary,
			description: entity.description,
			armorClass: entity.armorClass,
			hitPoints: entity.hitPoints,
			speed: entity.speed,
			speedText: formatSpeed(entity.speed),
			strength: entity.strength,
			dexterity: entity.dexterity,
			constitution: entity.constitution,
			intelligence: entity.intelligence,
			wisdom: entity.wisdom,
			charisma: entity.charisma,
			challengeRating:
				challengeRating === null
					? null
					: (FRACTIONS[challengeRating] ?? String(challengeRating)),
			xp: entity.xp,
			traits: entity.traits,
			actions: entity.actions,
			saves: entity.saves,
			skills: entity.skills,
			resistances: entity.resistances,
			immunities: entity.immunities,
			senses: entity.senses,
			languages: entity.languages,
		};
	},

	/** Throws Handlebars' error when the template can't compile or run. */
	renderMarkdown(templateHtml: string, entity: Entity) {
		const template = handlebars.compile(templateHtml);
		const context = statBlockRenderService.buildRenderContext(entity);
		return htmlToText(template(markLineBreaks(context)));
	},

	/** Null when there is no stat block to show; a broken template is reported in `text` so the lookup still succeeds. */
	async renderForEntity(db: Database, campaignId: string, entity: Entity) {
		if (
			entity.type !== "monster" ||
			entity.armorClass === null ||
			entity.hitPoints === null
		) {
			return null;
		}
		const { statBlockTemplateId } = await campaignService.getById(
			db,
			campaignId,
		);
		if (statBlockTemplateId === null) return null;
		const template = await statBlockTemplateService.getById(
			db,
			statBlockTemplateId,
		);
		try {
			return {
				text: statBlockRenderService.renderMarkdown(template.html, entity),
			};
		} catch (error) {
			const [reason] = (error as Error).message.split("\n");
			return {
				text: `The stat block template "${template.name}" couldn't be rendered: ${reason}`,
			};
		}
	},
};
