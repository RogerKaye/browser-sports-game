import type { NewsItem, WorldState } from '../types';
import { nextId } from '../generator/world';

const NEWS_CAP = 80;

export function addNews(world: WorldState, item: Omit<NewsItem, 'id' | 'date'>): void {
  world.news.push({ id: nextId(world, 'news'), date: world.currentDate, ...item });
  if (world.news.length > NEWS_CAP) world.news.splice(0, world.news.length - NEWS_CAP);
}
