// Quick-match rules, shared by the server (pairing) and the client (showing the current range).
const TIERS = ['iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'master'];

// Seconds of waiting after which each wider range opens.
const STAGES = [
  { after: 0, tierGap: 0, anyMode: false, anyDifficulty: false },
  { after: 10, tierGap: 1, anyMode: false, anyDifficulty: false },
  { after: 20, tierGap: 2, anyMode: true, anyDifficulty: false },
  { after: 40, tierGap: Infinity, anyMode: true, anyDifficulty: true },
];

function searchStage(waitedMs) {
  let stage = 0;
  STAGES.forEach((entry, index) => { if (waitedMs >= entry.after * 1000) stage = index; });
  return stage;
}

function requiredStage(a, b) {
  const gap = Math.abs(TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
  return STAGES.findIndex((stage) => gap <= stage.tierGap &&
    (stage.anyMode || a.battleMode === b.battleMode) &&
    (stage.anyDifficulty || a.difficulty === b.difficulty));
}

// Both sides must have waited long enough, so nobody gets a match outside the range on their screen.
function canMatch(a, b, now = Date.now()) {
  return a.account !== b.account && searchStage(now - Math.max(a.since, b.since)) >= requiredStage(a, b);
}

// Pairs up waiting players. The longest waiter picks first, takes the closest opponent and keeps their own rules.
function findPairs(waiting, now = Date.now()) {
  const queue = [...waiting].sort((a, b) => a.since - b.since);
  const pairs = [];
  while (queue.length > 1) {
    const first = queue.shift();
    const best = queue.filter((entry) => canMatch(first, entry, now))
      .sort((a, b) => requiredStage(first, a) - requiredStage(first, b))[0];
    if (!best) continue;
    queue.splice(queue.indexOf(best), 1);
    pairs.push([first, best]);
  }
  return pairs;
}

module.exports = { STAGES, searchStage, canMatch, findPairs };
