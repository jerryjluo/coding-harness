/**
 * Generates unique, human-readable feature names for the harness.
 *
 * Names follow the format `YYYY-MM-DD_HHMMSS-adj-adj-noun` where:
 * - The date/time prefix is UTC and ensures chronological uniqueness
 * - Two alphabetically-sorted adjectives and a noun provide memorability
 *
 * Example: `2026-03-28_143045-bold-keen-falcon`
 */

const ADJECTIVES = [
  'amber', 'bold', 'bright', 'calm', 'clever', 'coral', 'crisp', 'daring',
  'dawn', 'deep', 'dusty', 'eager', 'fern', 'fleet', 'frost', 'gentle',
  'gilt', 'golden', 'grand', 'hazy', 'ivory', 'keen', 'lush', 'maple',
  'misty', 'moss', 'noble', 'opal', 'pale', 'pine', 'plum', 'quiet',
  'rapid', 'ruby', 'rustic', 'sage', 'silk', 'slate', 'solar', 'stark',
  'steel', 'stone', 'sun', 'swift', 'teal', 'thorn', 'tide', 'vast',
  'vivid', 'warm', 'wild', 'winter', 'zen',
];

const NOUNS = [
  'anchor', 'arrow', 'basin', 'bloom', 'bluff', 'brook', 'cairn', 'cedar',
  'cliff', 'cloud', 'cove', 'crane', 'creek', 'crow', 'delta', 'dune',
  'eagle', 'elm', 'ember', 'falcon', 'fern', 'fjord', 'flame', 'flint',
  'forge', 'fox', 'glade', 'grove', 'harbor', 'hawk', 'heron', 'hill',
  'lark', 'leaf', 'ledge', 'marsh', 'mesa', 'moth', 'oak', 'orbit',
  'otter', 'peak', 'pine', 'pond', 'quail', 'rain', 'raven', 'reef',
  'ridge', 'river', 'robin', 'shore', 'spark', 'spire', 'stone', 'storm',
  'trail', 'vale', 'wren', 'wolf',
];

/** Selects a random element from a non-empty array. */
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Generates a timestamped feature name like `2026-03-28_143045-bold-keen-falcon`.
 *
 * The two adjectives are always sorted alphabetically so the same pair
 * always produces the same ordering regardless of draw order.
 */
export function generateFeatureName(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  const time = `${hh}${mm}${ss}`;
  const [a, b] = [pick(ADJECTIVES), pick(ADJECTIVES)].sort();
  return `${date}_${time}-${a}-${b}-${pick(NOUNS)}`;
}
