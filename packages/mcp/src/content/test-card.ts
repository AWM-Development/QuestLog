// Everything the temporary test card says is here, not in tool-descriptions.ts,
// so that the card can be removed in one piece.

export const TEST_CARD_DESCRIPTION =
	"Shows a test card with a made-up monster, to check whether this app displays QuestLog's cards. Use it only when the user asks for a test card. It reads and changes no campaign data.";

export const TEST_CARD_TEXT =
	"Test card: the Gravelback Lurker, a made-up monster (large beast, armour class 15, 76 hit points, speed 30 ft., burrow 15 ft.). If this app shows cards, a stat block appears with this answer.";

export const TEST_CARD_MONSTER = {
	name: "Gravelback Lurker",
	size: "Large",
	type: "beast",
	armorClass: 15,
	hitPoints: 76,
	speed: "30 ft., burrow 15 ft.",
};

export const TEST_CARD_HTML = `<article>
<h1>Gravelback Lurker</h1>
<p><em>Large beast, unaligned</em></p>
<hr>
<p><strong>Armour Class</strong> 15 (stony hide)</p>
<p><strong>Hit Points</strong> 76 (8d10 + 32)</p>
<p><strong>Speed</strong> 30 ft., burrow 15 ft.</p>
<table>
<thead><tr><th>Ability</th><th>Score</th><th>Modifier</th><th>Save</th></tr></thead>
<tbody>
<tr><td>Strength</td><td>18</td><td>+4</td><td>+6</td></tr>
<tr><td>Dexterity</td><td>10</td><td>+0</td><td>+0</td></tr>
<tr><td>Constitution</td><td>19</td><td>+4</td><td>+6</td></tr>
<tr><td>Intelligence</td><td>3</td><td>-4</td><td>-4</td></tr>
<tr><td>Wisdom</td><td>13</td><td>+1</td><td>+1</td></tr>
<tr><td>Charisma</td><td>6</td><td>-2</td><td>-2</td></tr>
</tbody>
</table>
<p><strong>Skills</strong> Perception +3, Stealth +4</p>
<p><strong>Senses</strong> darkvision 60 ft., tremorsense 30 ft., passive Perception 13</p>
<p><strong>Languages</strong> none</p>
<p><strong>Challenge</strong> 3 (700 XP)</p>
<h2>Traits</h2>
<p><strong><em>Looks Like Rubble.</em></strong> While it lies still, the lurker can't be told apart from a heap of broken stone.</p>
<p><strong><em>Loose Footing.</em></strong> The ground within 10 feet of the lurker is difficult terrain for creatures that can't burrow.</p>
<p><strong><em>Patient Hunter.</em></strong> The lurker has advantage on attack rolls against a creature that hasn't acted yet in the fight.</p>
<h2>Actions</h2>
<p><strong><em>Multiattack.</em></strong> The lurker makes one bite attack and one claw attack.</p>
<p><strong><em>Bite.</em></strong> Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 15 (2d10 + 4) piercing damage, and a Medium or smaller target is grappled (escape DC 14).</p>
<p><strong><em>Claw.</em></strong> Melee Weapon Attack: +6 to hit, reach 10 ft., one target. Hit: 11 (2d6 + 4) slashing damage.</p>
<p><strong><em>Gravel Spray (Recharge 5-6).</em></strong> The lurker flings stones in a 15-foot cone. Each creature there makes a DC 14 Dexterity saving throw, taking 21 (6d6) bludgeoning damage on a failure, or half as much on a success.</p>
<h2>Reactions</h2>
<p><strong><em>Settle.</em></strong> When a creature it has grappled tries to stand, the lurker shifts its weight and knocks that creature prone.</p>
<p>End of the test card.</p>
</article>`;
