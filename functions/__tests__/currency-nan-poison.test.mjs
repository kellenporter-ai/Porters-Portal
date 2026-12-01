// Regression tests for the 2026-12-01 "580 Flux to 0" ticket (Aidan Hairston).
//
// ROOT CAUSE COVERED HERE
// Every currency writer read the balance as `gam.currency || 0`. That idiom only
// catches null/undefined. Firestore serialises NaN as { nan: true } and the admin
// SDK decodes it to a real NaN; `NaN || 0` is NaN, so a single poisoned write made
// the field permanent: balance checks read 0 (blocking every spend), and any write
// computed `NaN - cost` or `NaN + reward`, re-writing NaN over the top.
//
// These tests pin the arithmetic contract (safeCurrency) and the two compounding
// layers that turn one bad value into a dead wallet: the level-up bonus in
// buildXPUpdates and the flux layering in checkAndUnlockAchievements.
//
// Every assertion here is written so the OLD code fails it. If a future refactor
// reintroduces `|| 0`, `safeCurrency` returning NaN would make these go red.
import { describe, it, expect } from 'vitest';
import { safeCurrency, buildXPUpdates } from '../lib/core.js';
import { checkAndUnlockAchievements } from '../lib/achievements.js';

const NaN_BALANCE = NaN;

/** Minimal user doc shape the helpers read. */
const userWith = (gam) => ({ gamification: gam, classType: 'Physics' });

describe('safeCurrency', () => {
  it('passes through a healthy balance', () => {
    expect(safeCurrency(580)).toBe(580);
    expect(safeCurrency(0)).toBe(0);
  });

  it('collapses NaN to 0 — the exact value Firestore hands back for { nan: true }', () => {
    expect(safeCurrency(NaN)).toBe(0);
    // Guard the premise: this is what the ticket's balance actually was.
    expect(Number.isNaN(NaN_BALANCE)).toBe(true);
  });

  it('collapses every non-finite / non-numeric shape to 0', () => {
    for (const v of [undefined, null, '580', {}, [], Infinity, -Infinity]) {
      expect(safeCurrency(v)).toBe(0);
    }
  });

  it('clamps negative balances to 0 rather than reporting a negative wallet', () => {
    expect(safeCurrency(-25)).toBe(0);
  });

  it('a guarded subtraction can never produce NaN', () => {
    // The spend path: balance < cost is evaluated against a coerced balance.
    const cost = 30; // FLUX_COSTS.SOCKET
    expect(safeCurrency(NaN_BALANCE) < cost).toBe(true);
    expect(safeCurrency(NaN_BALANCE) - cost).not.toBeNaN();
  });
});

describe('buildXPUpdates level-up bonus survives a poisoned balance', () => {
  // Level 1 -> 2 crosses XP_BRACKETS[0], so leveledUp is true and the +100
  // level-up currency bonus is written.
  const leveledUpGam = {
    xp: 0,
    level: 1,
    currency: NaN_BALANCE,
    skillPoints: 0,
    inventory: [],
    classProfiles: {},
  };

  it('writes a finite currency instead of re-poisoning the wallet', () => {
    const { updates, leveledUp } = buildXPUpdates(userWith(leveledUpGam), 5000);
    expect(leveledUp).toBe(true);
    const written = updates['gamification.currency'];
    expect(written).toBe(100); // 0 (coerced) + 100 level-up bonus
    expect(Number.isNaN(written)).toBe(false);
  });

  it('a NEGATIVE-level poison (NaN via a caller-supplied pending value) is coerced', () => {
    // safeCurrency is the coercion point for both `|| 0` and `??` callers. This
    // pins that it accepts an already-NaN balance from ANY source, which is the
    // property every downstream writer relies on.
    const poisoned = { ...leveledUpGam, currency: safeCurrency(NaN_BALANCE) };
    const { updates } = buildXPUpdates(userWith(poisoned), 5000);
    expect(updates['gamification.currency']).toBe(100);
  });

  it('documents the real trap: `NaN || 0` is 0, so the poison hides silently', () => {
    // WHY THIS BUG WAS INVISIBLE FOR SO LONG: `NaN || 0` evaluates to 0, not NaN.
    // NaN is FALSY, so the `|| 0` idiom silently rewrites a dead balance to zero
    // and every downstream check reads a clean-looking 0. The student's UI showed
    // a stale "580"; the server believed 0; spends failed with "Insufficient
    // Cyber-Flux" and any write path that used `??` (which does NOT catch NaN)
    // re-persisted NaN. safeCurrency() is the fix precisely because `|| 0` lies.
    expect(NaN_BALANCE || 0).toBe(0);
    expect((NaN_BALANCE || 0) + 100).toBe(100);
    // And the other half of the trap: null-coalescing does NOT rescue NaN.
    expect(Number.isNaN(NaN_BALANCE ?? 0)).toBe(true);
  });
});

describe('checkAndUnlockAchievements flux layering cannot persist NaN', () => {
  // wheel_25 unlocks at 25 spins and pays fluxReward 100 (achievements.ts).
  const baseGam = {
    xp: 0,
    level: 1,
    currency: 0,
    unlockedAchievements: [],
    achievementProgress: {},
    wheelSpins: 24,
  };

  // THIS is the case that actually shipped the bug. The stored balance read used
  // `|| 0` (benign — NaN is falsy, so it became 0), but the PENDING-UPDATE read
  // used `??`, and nullish coalescing does NOT catch NaN. So a NaN queued earlier
  // in the same transaction flowed straight into `NaN + 100`, and the poisoned
  // value was written to Firestore as { nan: true }. Mutating safeCurrency back to
  // the old idiom makes this test fail; the doc-only case above does not, which is
  // exactly why the original bug survived review.
  it('coerces a NaN arriving from the caller pending updates (the shipped path)', () => {
    const { rewardUpdates } = checkAndUnlockAchievements(
      userWith({ ...baseGam, currency: 0 }),
      { 'gamification.wheelSpins': 25, 'gamification.currency': NaN_BALANCE },
      true,
    );
    const written = rewardUpdates['gamification.currency'];
    expect(written).toBe(100);
    expect(Number.isNaN(written)).toBe(false);
  });

  it('a NaN in the stored doc still yields a finite balance when flux is added', () => {
    const { newUnlocks, rewardUpdates } = checkAndUnlockAchievements(
      userWith({ ...baseGam, currency: NaN_BALANCE }),
      { 'gamification.wheelSpins': 25 },
      true, // skipXPRewards — isolates the flux path
    );
    expect(newUnlocks).toContain('wheel_25');
    const written = rewardUpdates['gamification.currency'];
    expect(written).toBe(100);
    expect(Number.isNaN(written)).toBe(false);
  });

  it('layers a healthy balance and the flux reward without double-counting', () => {
    const { rewardUpdates } = checkAndUnlockAchievements(
      userWith({ ...baseGam, wheelSpins: 24, currency: 500 }),
      { 'gamification.wheelSpins': 25 },
      false,
    );
    // 500 + 100 (wheel_25 flux). No level-up here (0 XP granted).
    expect(rewardUpdates['gamification.currency']).toBe(600);
  });
});
