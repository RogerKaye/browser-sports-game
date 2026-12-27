import type { SeasonAward } from '../../engine';

export const AWARD_LABELS: Record<SeasonAward['title'], string> = {
  GOLDEN_BOOT: 'Golden Boot (goals)',
  PLAYMAKER: 'Playmaker (assists)',
  GOLDEN_GLOVE: 'Golden Glove (clean sheets)',
  PLAYER_OF_SEASON: 'Player of the Season (rating)',
  YOUNG_PLAYER: 'Young Player (rating)',
};
