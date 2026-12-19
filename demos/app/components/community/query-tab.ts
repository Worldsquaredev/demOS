/** The community-page tab a link asks for (?tab=…, ?new=election), or
 *  null when the link names none. `gpolls` is the old name for polls. */
export function queryTab(tab: string | null, create: string | null, tabs: readonly string[]): string | null {
  if (create === 'election') return 'elections';
  if (tab && tabs.includes(tab)) return tab;
  return tab === 'gpolls' ? 'polls' : null;
}
