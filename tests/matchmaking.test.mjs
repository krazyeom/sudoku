import test from 'node:test';
import assert from 'node:assert/strict';
import { canMatch, findPairs, searchStage } from '../lib/matchmaking.js';

const NOW = 1_000_000;
const player = (account, waited, extra = {}) =>
  ({ account, tier: 'bronze', battleMode: 'normal', difficulty: 'medium', since: NOW - waited * 1000, ...extra });
const match = (a, b) => canMatch(a, b, NOW);

test('identical settings match immediately, the same account never does', () => {
  assert.ok(match(player('a', 0), player('b', 0)));
  assert.ok(!match(player('a', 99), player('a', 99)));
});

test('range widens in steps: tier, then battle mode, then difficulty', () => {
  const cases = [
    [{ tier: 'silver' }, 10], [{ tier: 'iron' }, 10], [{ tier: 'gold' }, 20], [{ battleMode: 'hard' }, 20],
    [{ tier: 'master' }, 40], [{ difficulty: 'hard' }, 40],
  ];
  for (const [extra, seconds] of cases) {
    assert.ok(!match(player('a', seconds - 1), player('b', seconds - 1, extra)), JSON.stringify(extra));
    assert.ok(match(player('a', seconds), player('b', seconds, extra)), JSON.stringify(extra));
  }
  assert.deepEqual([0, 9999, 10000, 20000, 40000].map(searchStage), [0, 0, 1, 2, 3]);
});

test('a new arrival is not pulled into settings they did not choose', () => {
  assert.ok(!match(player('a', 300), player('b', 0, { difficulty: 'hard' })));
});

test('the longest waiter comes first and gets the closest opponent', () => {
  const pairs = findPairs([
    player('late', 41), player('far', 50, { difficulty: 'hard' }), player('first', 60), player('odd', 45, { tier: 'master' }),
  ], NOW);
  assert.deepEqual(pairs.map((pair) => pair.map((p) => p.account)), [['first', 'late'], ['far', 'odd']]);
});
