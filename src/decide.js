/** One phrase can trigger twice, so a second "deafen me" this soon is ignored. */
export const COOLDOWN_MS = 3000;

/**
 * Turns a heard phrase into an action, or null for "do nothing".
 *
 * "Deafened" here means sent away by the bot, in the quiet channel or not.
 *
 * - "deafen me" deafens only the speaker. Nobody can deafen someone else.
 * - A deafened speaker comes back with "undeafen me" OR "deafen me", because
 *   the "un" is easy to mishear. "Defend me" counts too, but only for them: it
 *   must never deafen anyone, since people say it in games.
 * - "deafen 2" and "undeafen 2" both bring person 2 back.
 */
export function decide({ label, speakerId, isDeafened, numbers, msSinceLastChange = Infinity }) {
  if (label.startsWith('back_')) {
    const userId = numbers[label.slice('back_'.length)];
    return userId && isDeafened(userId) ? { type: 'undeafen', userId } : null;
  }
  if (label === 'undeafen_me' || label === 'defend_me') {
    return isDeafened(speakerId) ? { type: 'undeafen', userId: speakerId } : null;
  }
  if (label === 'deafen_me') {
    if (msSinceLastChange < COOLDOWN_MS) return null;
    return { type: isDeafened(speakerId) ? 'undeafen' : 'deafen', userId: speakerId };
  }
  return null;
}
