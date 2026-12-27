export type CareerRoute =
  /** `id` is the open sub-tab, kept in the URL so Back returns to it. */
  | { screen: 'home' | 'squad' | 'calendar' | 'league' | 'market'; id?: string }
  | { screen: 'player' | 'match' | 'club' | 'live'; id: string };

export type Route = { saveId: null } | ({ saveId: string } & CareerRoute);

const TABS = ['home', 'squad', 'calendar', 'market', 'league'] as const;

/** Routes live in the hash (`#/c/<save>/<screen>[/<id>]`), so reload, back and forward all just work. */
export function parseRoute(hash: string): Route {
  const [root, saveId, screen, id] = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (root !== 'c' || !saveId) return { saveId: null };
  if ((screen === 'player' || screen === 'match' || screen === 'club' || screen === 'live') && id) return { saveId, screen, id };
  const tab = TABS.find((t) => t === screen) ?? 'home';
  return id && tab === screen ? { saveId, screen: tab, id } : { saveId, screen: tab };
}

export function routeHash(route: Route): string {
  if (route.saveId === null) return '#/';
  const base = `#/c/${encodeURIComponent(route.saveId)}/${route.screen}`;
  return route.id ? `${base}/${encodeURIComponent(route.id)}` : base;
}
