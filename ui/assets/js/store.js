// Favorites, recent and usage counts, kept in this browser's localStorage only.
const K = { fav: 'og.favs', recent: 'og.recent', uses: 'og.uses' };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const store = {
  favs: () => read(K.fav, []),
  isFav: id => read(K.fav, []).includes(id),
  toggleFav(id) { const f = read(K.fav, []); const i = f.indexOf(id); if (i >= 0) f.splice(i, 1); else f.unshift(id); write(K.fav, f); return i < 0; },
  recent: () => read(K.recent, []),
  clearRecent: () => write(K.recent, []),
  used(id) {
    const r = read(K.recent, []).filter(x => x !== id); r.unshift(id); write(K.recent, r.slice(0, 16));
    const u = read(K.uses, {}); u[id] = (u[id] || 0) + 1; write(K.uses, u);
  },
  uses: id => read(K.uses, {})[id] || 0,
  most(n) { return Object.entries(read(K.uses, {})).filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]); },
  get: (k, d) => read('og.t.' + k, d),
  set: (k, v) => write('og.t.' + k, v),
};
