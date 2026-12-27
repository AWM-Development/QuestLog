import Handlebars from "handlebars";
import type { Database } from "../db/index.js";
import type { entities } from "../db/schema/index.js";
import { campaignService } from "./campaign.service.js";
import { statBlockTemplateService } from "./stat-block-template.service.js";

type Entity = typeof entities.$inferSelect;

// Templates are DM-authored in a single-user app (G-036), so their bodies are
// not sanitised; Handlebars escapes the placeholder values.
const handlebars = Handlebars.create();
// `log` writes to stdout, which carries the stdio MCP protocol.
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
	if (tag === "li" && !closing) return `${BLOCK_EDGE}${BULLET}`;
	return heading || BLOCK_TAGS.test(tag) ? BLOCK_EDGE : "";
}

// `&lt;` and `&gt;` are absent on purpose: a value's markup stays escaped.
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

function htmlToText(html: string) {
	return (
		html
			.replace(/<!--[\s\S]*?-->/g, "")
			.replace(/<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, "")
			.replace(/<![^>]*>/g, "")
			// As in HTML, source layout is only a space.
			.replace(/[ \t\r\n\f]+/g, " ")
			.replace(
				/<(\/?)([a-z][a-z0-9-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi,
				(_match, slash: string, tag: string) =>
					markFor(slash === "/", tag.toLowerCase()),
			)
			// Emphasis around nothing (an unset field) leaves no asterisks.
			.replace(/\uE003(\*+) *\uE004\1/g, "")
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
	/** What a template can interpolate. Fields are picked one by one so that `dmNotes` never reaches text that may be read to players. */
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
		return htmlToText(
			template(statBlockRenderService.buildRenderContext(entity)),
		);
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
