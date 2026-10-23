import { levelOneChallenges } from './levels/level-1.js';
import type { Challenge } from './schema.js';

export { challengeSchema } from './schema.js';
export type { Challenge, ChallengeCheck } from './schema.js';

export const challenges: readonly Challenge[] = levelOneChallenges;

export function getChallenge(id: string): Challenge | undefined {
  return challenges.find((challenge) => challenge.id === id);
}

export function getChallengesForTrack(track: 'beginner' | 'sql'): readonly Challenge[] {
  return challenges
    .filter((challenge) => challenge.track === track)
    .sort((a, b) => a.order - b.order);
}
