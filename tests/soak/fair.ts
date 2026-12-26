/** Two regions joined by a portal, with a fixed number of tokens and nothing that makes or destroys any. */
export const TOKENS = 100;
export const REGIONS = ["fair-east", "fair-west"] as const;
const ROOMS = ["gate", "tent", "stage"];

const tokensIn = (region: string, first: number, count: number): string => Array.from({ length: count }, (_, index) =>
  `item token-${first + index} { name "Token ${first + index}"; description "A numbered disc."; tags token${index % 10 ? "" : " heavy"}; in ${ROOMS[index % ROOMS.length]} }`).join("\n");

const fair = (region: string, other: string, first: number, arrival: string): { name: string; text: string } => ({
  name: `${region}.md`,
  text: `\`\`\`kdl
pack ${region} version="1.0.0" format=1 { uses classic-fantasy }
region ${region} { name "${region}"; description "A fair."; visibility public; entrance gate; arrival { ${arrival} } }
location gate { name "Gate"; description "A gate."; exit in to=tent; exit portal to=${other}:gate; exit void to=void }
location tent { name "Tent"; description "A tent."; exit out to=gate; exit up to=stage }
location stage { name "Stage"; description "A stage."; exit down to=tent }
item button { name "Button"; description "A big button."; tags token }
${tokensIn(region, first, TOKENS / 2)}
\`\`\``,
});

export const FAIR_PACKS = [
  fair("fair-east", "fair-west", 1, "convert tag=token to=button"),
  fair("fair-west", "fair-east", TOKENS / 2 + 1, "refuse tag=heavy; convert tag=token to=button"),
];
