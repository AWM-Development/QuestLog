/**
 * Labelled session-style sentences for `detectSpans`. Every name and sentence
 * is invented. One campaign: `SESSION_CAST` is its entities, and a name listed
 * twice is two entities.
 */

export const SESSION_CAST = [
	"Strahd",
	"Doran",
	"Ash",
	"Pip",
	"The Ember",
	"Mira Duskwood",
	"Vessik Harrowgate",
	"Lantern Guild",
	"Captain Sorrel",
	"The Salt Choir",
	"Thornwick",
	"Quillon",
	"Brindle",
	"Garrow",
	"Mossgate",
	"Ilse Varn",
	"Hollow Crown",
	"Room 2",
	"Room 13",
	"Aldric",
	"Aldric",
] as const;

export interface SessionMention {
	text: string;
	/** Entities the sentence names exactly, in order of appearance. */
	exact?: string[];
	/** Misspellings, as [words written, entity meant]. */
	typos?: [string, string][];
}

export const SESSION_MENTIONS: SessionMention[] = [
	// common words that look like a name
	{ text: "They sailed out across the sea at dawn." },
	{ text: "A flash of light filled the cellar." },
	{ text: "The ashes were still warm when we arrived." },
	{ text: "Everyone agreed the plan was the best one." },
	{ text: "We stopped at the inn for the evening." },
	{ text: "The hearth had burned down to embers." },
	{ text: "The goblins lit their pipes and waited." },
	{ text: "He washed the mud off his boots." },
	{ text: "The crowd gathered in the hollow." },
	{ text: "A thorn wicked its way into her glove." },
	{ text: "The guard had a lantern and little else." },
	{ text: "Someone left the door open to the courtyard." },
	// a short name inside a longer word
	{ text: "The pipers played while Pip counted coins.", exact: ["Pip"] },
	{ text: "Ashby is a town we have not visited yet." },
	{ text: "The washerwoman asked Ash for help.", exact: ["Ash"] },
	{ text: "Ash-grey clouds rolled over the pass." },
	{ text: "The dorans of the valley are a kind of bird." },
	// possessives and punctuation
	{ text: "Doran's horse threw a shoe.", exact: ["Doran"] },
	{ text: "We searched Mira Duskwood’s cabin.", exact: ["Mira Duskwood"] },
	{ text: "Quillon'll meet us at the bridge.", exact: ["Quillon"] },
	{ text: '"Brindle," she whispered, "run."', exact: ["Brindle"] },
	{ text: "The party (and Garrow) slept badly.", exact: ["Garrow"] },
	{ text: "They reached Mossgate.", exact: ["Mossgate"] },
	{ text: "ILSE VARN signed the contract.", exact: ["Ilse Varn"] },
	{
		text: "The Lantern  Guild raised its prices.",
		exact: ["Lantern Guild"],
	},
	{ text: "The Ember burned all night.", exact: ["The Ember"] },
	{
		text: "Captain Sorrel arrested Doran at the docks.",
		exact: ["Captain Sorrel", "Doran"],
	},
	{
		text: "Strahd watched Vessik Harrowgate leave Thornwick.",
		exact: ["Strahd", "Vessik Harrowgate", "Thornwick"],
	},
	{
		text: "The Salt Choir sang for the Hollow Crown.",
		exact: ["The Salt Choir", "Hollow Crown"],
	},
	// typos
	{ text: "Straahd walked through the mist.", typos: [["Straahd", "Strahd"]] },
	{
		text: "We never found Thornwik on the map.",
		typos: [["Thornwik", "Thornwick"]],
	},
	{ text: "Quillion offered to pay.", typos: [["Quillion", "Quillon"]] },
	{ text: "Brindel kept watch.", typos: [["Brindel", "Brindle"]] },
	{ text: "Garow lost the dice game.", typos: [["Garow", "Garrow"]] },
	{
		text: "Mira Duskwod tracked the wolves.",
		typos: [["Mira Duskwod", "Mira Duskwood"]],
	},
	{
		text: "Vesik Harrowgate sent a letter.",
		typos: [["Vesik Harrowgate", "Vessik Harrowgate"]],
	},
	{
		text: "The Lantern Gild closed early.",
		typos: [["Lantern Gild", "Lantern Guild"]],
	},
	// two entities of one name
	{ text: "Aldric was mentioned at the tavern.", exact: ["Aldric"] },
	{ text: "Nobody in Aldric trusts Doran.", exact: ["Aldric", "Doran"] },
	// numbered rooms
	{ text: "We took the key from room 12." },
	{ text: "The trap in Room 2 went off.", exact: ["Room 2"] },
	{ text: "Room 13 was empty, and so was room 3.", exact: ["Room 13"] },
	{ text: "They barricaded room 20 and rested." },
	{ text: "Rooom 2 smelled of smoke.", typos: [["Rooom 2", "Room 2"]] },
];
