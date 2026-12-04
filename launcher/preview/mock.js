// Предпросмотр интерфейса в обычном браузере (без Electron): подставляет «ненастоящий» мост sa с тестовыми данными.
// Ничего не скачивается и не сохраняется. Открывайте preview.html двойным щелчком (Chrome/Edge/Firefox).
// Параметры в адресе: ?mode=simple | advanced, ?welcome=1, ?theme=dark|light|amoled, ?lang=ru|en
(() => {
  const q = new URLSearchParams(location.search), now = Date.now();
  const svg = c => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${c}"/></svg>`);
  const settings = { lang: q.get('lang') || 'ru', theme: q.get('theme') || 'dark', accent: '#6c8cff', ...(q.get('fx') === '1' ? {} : { fxCube: false, fxWx: false, fxGlitch: false }),   // тяжёлые переходы в тестах выключены (?fx=1 включает)
     uiMode: q.get('mode') === 'simple' ? 'simple' : 'advanced', welcomed: q.get('welcome') !== '1', memory: 4096, selected: 'a1', checkUpdates: false, lite: q.get('lite') === '1', anims: q.get('anims') !== '0', customBg: '#12141a', customCard: '#1b1f29', customBgs: [], customBgSel: '' };
  const inst = [
    { id: 'i1', name: 'Vox Vanilla', mc: '1.21.1', loader: 'fabric', loaderVersion: '0.16.9', iconData: '', playtime: 7200, lastPlayed: now - 36e5, group: '', memory: 4096 },
    { id: 'i2', name: 'Моя сборка', mc: '1.20.1', loader: 'forge', loaderVersion: '47.2.0', iconData: '', playtime: 0, lastPlayed: 0, group: 'Мои', memory: 6144,
      manual: [{ name: 'someblocked-mod.jar', reason: 'blocked', url: 'https://www.curseforge.com/projects/1', kind: 'mod' }] },
    { id: 'i3', name: 'Чистая 26.1', mc: '26.1', loader: 'vanilla', loaderVersion: '', iconData: '', playtime: 600, lastPlayed: now - 864e5, group: '' }
  ];
  const mcv = [['26.3', 'release', 2], ['26.2', 'release', 150], ['26.1', 'release', 240], ['1.21.1', 'release', 400], ['1.20.1', 'release', 900], ['25w14a', 'snapshot', 3], ['1.8.9', 'old_release', 3000]].map(([id, type, d]) => ({ id, type, time: now - d * 864e5 }));
  const hit = (n, i, src) => ({ id: String(i), title: n, desc: 'Описание сборки или мода для предпросмотра', icon: svg('#4a8'), downloads: 123456 * i, author: 'author', type: 'mod', src: src || 'modrinth', loaders: ['fabric'] });
  const png = svg('#a67');   // вместо настоящих скинов
  const F = {
    'whatsnew:get': () => q.get('whatsnew') ? { version: '2.5.6', notes: [{ text: 'Проверка запуском + скины Mojang/Ely.by', pr: 9 }, { text: 'Лаунчер почти не ест память, пока идёт игра', pr: 10 }, { text: 'Поле мыши в погоде меньше', pr: null }] } : null,
    'app:init': () => ({ platform: q.get('os') || 'win32', accounts: [{ id: 'a1', name: 'Steve', p: 'ms' }], site: 'https://sa.example', version: '1.7.0', locale: 'ru', settings }),
    'boost:info': o => { const pr = o.preset || 'balanced', m = { balanced: [6144, 1024], fps: [8192, 4096], weak: [3072, 512] }[pr]; return { hw: { ram: 16384, cores: 8 }, rec: 'balanced', current: '', preset: pr, plan: { mem: m[0], xms: m[1], gc: 'G1', java: 21, flags: '-XX:+UseG1GC -XX:+DisableExplicitGC -XX:MaxGCPauseMillis=100' }, opts: { exists: true, backup: false, changes: [{ key: 'renderDistance', from: '16', to: '12' }, { key: 'particles', from: '0', to: '1' }] }, userFlags: false, userMem: false, running: false }; }, 'boost:apply': () => ({ changed: 2 }), 'boost:off': () => ({}),
    'bedrock:info': () => ({ supported: true, editions: [{ id: 'release', installed: q.get('br') !== '0', version: '1.21.50.7', dir: 'C:\\Users\\Steve\\AppData\\Roaming\\Minecraft Bedrock\\Users\\Shared\\games\\com.mojang' }, { id: 'preview', installed: false, version: '' }] }),
    'bedrock:worlds': () => [{ folder: 'abc=', owner: 'Shared', name: 'Мой мир', time: now - 36e5, size: 84e6, icon: '' }, { folder: 'def=', owner: 'Shared', name: 'Выживание 2', time: now - 4 * 864e5, size: 210e6, icon: '' }],
    'bedrock:packs': () => [{ kind: 'resource', folder: 'Faithful', name: 'Faithful 32x', version: '1.2.0', desc: 'Классические текстуры', size: 12e6, icon: '' }, { kind: 'behavior', folder: 'Addon', name: 'Better Mobs', version: '2.0.1', desc: '', size: 3e6, icon: '' }],
    'bedrock:catSearch': o => ({ more: (o.offset || 0) < 20, hits: ['Dragon Mounts', 'Lucky Blocks', 'More Furniture', 'Simple Guns'].map((n, i) => ({ id: String(100 + i + (o.offset || 0)), title: n, desc: 'Описание аддона для предпросмотра', icon: i % 2 ? '' : svg('#a64'), downloads: 987654 / (i + 1), author: 'creator', url: 'https://www.curseforge.com/minecraft-bedrock/addons/x', type: o.type })) }),
    'bedrock:catInstall': () => ({ files: ['1-addon.mcaddon'], name: 'addon' }),
    'bedrock:servers': l => { window.__brs = Array.isArray(l) ? l : (window.__brs || [{ name: 'The Hive', host: 'geo.hivebedrock.network', port: 19132 }]); return window.__brs; },
    'inst:check': () => window.__chk || { level: 'ok', items: [{ level: 'ok', code: 'env', args: { mc: '1.21.1', loader: 'fabric', loaderVersion: '0.16' } }], counts: { ok: 1, warn: 0, critical: 0 }, fixes: [] },
    'mods:report': () => window.__mods || { counts: { ok: 1, warn: 1, bad: 1, off: 0 }, rows: [
      { file: 'a.jar', title: 'Sodium', version: '0.6', enabled: true, pid: 'p1', icon: '', issues: [], status: 'ok' },
      { file: 'b.jar', title: 'Iris', version: '1.8-beta', enabled: true, pid: 'p2', icon: '', issues: [{ type: 'unstable', vtype: 'beta' }, { type: 'potential', with: 'OptiFine' }], status: 'warn' },
      { file: 'c.jar', title: 'Old Mod', version: '1.0', enabled: true, pid: 'p3', icon: '', issues: [{ type: 'incompat', why: 'mc', need: '1.19', have: '1.21.1' }, { type: 'missinglib', id: 'fabric-api' }], status: 'bad' }] },
    'mods:plan': () => ({ kind: 'version', file: 'c.jar', from: { title: 'Old Mod', version: '1.0', vtype: 'release' }, to: { title: 'Old Mod', version: '2.0-beta', vtype: 'beta', versionId: 'v', pid: 'p3' }, unstable: true, older: false }),
    'perf:snapshot': () => window.__perf || { alive: true, allocMB: 4096, advice: [{ code: 'ramNearLimit', rss: 3980, alloc: 4096 }], summary: { gameCpu: { avg: 38, max: 71 }, sysCpu: { avg: 45, max: 80 } },
      samples: Array.from({ length: 40 }, (_, k) => ({ gameCpu: k % 13 === 5 ? null : 30 + 25 * Math.sin(k / 4), gameRamMB: 2600 + k * 35, allocMB: 4096, sysCpu: 40 + 20 * Math.cos(k / 5), sysRamUsedMB: 9000 + k * 20, sysRamTotalMB: 16000, gpu: null, fps: null, tps: null, heapMB: null })) },
    'updates:report': () => window.__upd || ({ time: Date.now(), latestGame: '1.21.4', launcher: { current: '1.9.7', latest: '1.9.8', available: true }, instances: [
      { id: 'i1', name: 'Vox Vanilla', mc: '1.21.1', loader: 'fabric', running: false, error: '', newGame: '1.21.4', updates: [
        { file: 'a.jar', title: 'Sodium', from: '0.6.0', to: '0.6.1', stable: true, vtype: 'release', major: false },
        { file: 'b.jar', title: 'Iris', from: '1.7.0', to: '1.8.0-beta', stable: false, vtype: 'beta', major: false },
        { file: 'c.jar', title: 'Create', from: '5.1', to: '6.0', stable: true, vtype: 'release', major: true }] },
      { id: 'i2', name: 'Vox PvP', mc: '1.8.9', loader: 'forge', running: false, error: 'offline', updates: [], newGame: '' }] }),
    'recovery:info': () => window.__rec || ({ trashSize: 4200000, trash: [{ id: '2026-11-28T10/sodium.jar', file: 'sodium.jar', title: 'Sodium', version: '0.6.1', reason: 'removed', time: Date.now() - 3600e3, size: 1900000 }, { id: 'archive/old.jar', file: 'old.jar', title: '', version: '', reason: 'archive', time: Date.now() - 86400e3, size: 2300000 }],
      points: [{ name: 'snap-1', kind: 'manual', time: Date.now() - 600e3, reason: 'install', label: '', mods: 24, size: 52000000, undone: false, fixed: [] }, { name: 'repair-2', kind: 'repair', time: Date.now() - 86400e3, reason: 'clean', label: 'до обновления', mods: 22, size: 50000000, undone: true, fixed: [] }] }),
    'inst:list': () => inst, 'inst:recent': () => q.get('recent') === '1' ? { worlds: [{ inst: 'i1', folder: 'Новый мир', name: 'Новый мир', instName: 'Vox Vanilla', icon: '' }, { inst: 'i1', folder: 'Выживание', name: 'Выживание', instName: 'Моя сборка', icon: '' }], servers: [{ inst: 'i1', ip: 'play.example.net', name: 'Example Server', icon: '' }] } : { worlds: [], servers: [] }, 'mc:versions': () => mcv,
    'loader:versions': () => ['0.16.9', '0.16.8'], 'loader:fallback': () => '26.2',
    'cat:search': o => ({ total: 40, limit: 20, hits: ['Sodium', 'Lithium', 'Iris Shaders', 'Create'].map((n, i) => hit(n, i + 1, o && o.src)) }),
    'build:list': () => [{ id: 'vanilla-sa', name: 'Vox Vanilla', loader: 'fabric', desc: 'Ванильный опыт с оптимизацией и красотой', icon: '../src/renderer/builds/vanilla-sa.jpg', mods: ['Sodium', 'Lithium'], resourcepacks: ['Faithful'], shaders: ['Complementary'] }],
    'build:versions': () => ['26.1', '1.21.1'],
    'inst:content': o => o.kind === 'mods' || o.kind === 'mod' ? [{ file: 'sodium.jar', title: 'Sodium', version: '0.6.0', enabled: true, pid: 'AANobbMI', icon: svg('#48a'), size: 900000 }, { file: 'lithium.jar', title: 'Lithium', version: '0.14', enabled: false, pid: 'gvQqBUqZ', icon: svg('#8a4'), size: 500000 }] : [],
    'inst:worlds': () => [{ name: 'Новый мир', size: 52e6, time: now - 36e5 }, { name: 'Выживание', size: 310e6, time: now - 5 * 864e5 }],
    'inst:backups': () => [{ name: 'saves-manual-x', reason: 'manual', time: now - 864e5, size: 40e6, worlds: 2 }],
    'cloud:limits': () => ({ share: { maxBytes: 26214400, ttlDays: 7 }, cloud: { keep: 5, maxBytes: 157286400 } }),
    'cloud:list': () => { throw new Error('err:cloudNoServer'); },
    'skin:profile': () => ({ id: 'a1', name: 'Steve', variant: 'classic', skin: q.get('skin')==='1' ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAABK0lEQVR4Xu2asQ2DMBAAQ5R5qFN4nIzAGIyQIsO4yBxMwAaJFCkFtuSH+CP77TuJAmHA3D/gBw8ngXVdX6km4zgmj7AsyyCdoyTnkievAQTUEIWSIKCk/RpAQA1RKMngHi75np/vQvfm9PZpSjfw/lp0nNB9BuwScPX+s3wJ1y2zS0DLXPZc3NO5TbNw3TLdZwACLKevBtE7OKz/w3pfqu///f0gt38h3WcAAjTuI8tEtUA09g+G8tHY/jZtrv9o7SDVCuLxhf5JtUb3GYAAy/evBgjQsGgZBFiOngYI0LBoGQRYjh4AAAAAAAAAwC+oz9HL/X+fu/9Ruv8ihICjKdMa2c+AcK6x+vyCzP//Et1nAAKkFGkdBLQeYQkESIZaBwGtR1gCAZKh1nkDkttU3WR6ovEAAAAASUVORK5CYII=' : png, capes: [] }), 'skin:saved': () => [], 'skin:head': () => '',
    'wizard:plan': o => { const r = (o.items || []).map(i => ({ project: i.project, title: i.title, icon: i.icon, type: i.type, neededBy: [], ok: true, version: 'v1', versionName: '1.0' })); if (r.some(x => x.type === 'mod')) r.push({ project: 'DEPDEP01', title: 'Fabric API', icon: svg('#c84'), type: 'mod', neededBy: [r.find(x => x.type === 'mod').title], ok: true, version: 'v2', versionName: '0.100' }); return r; },
    'wizard:create': o => ({ instance: inst[0], installed: (o.items || []).length, failed: [] }),
    'bg:add': rid => window.__bgAdd ? window.__bgAdd(rid) : null, 'bg:remove': id => window.__bgRemove ? window.__bgRemove(id) : { list: [], sel: '' },
    // Бэкенд-заглушка для проверки интерфейса Community: ?backend=1 (в обычном превью бэкенда нет)
    ...(q.get('backend') === '1' ? (() => {
      const items = [{ type: 'mod', slug: 'sodium', name: 'Sodium' }, { type: 'mod', slug: 'lithium', name: 'Lithium' }, { type: 'shader', slug: 'complementary-reimagined', name: 'Complementary' }];
      const mk = (id, t, st, extra = {}) => ({ id, title: t, desc: 'Описание ' + t, mcVersion: '1.20.1', loader: 'fabric', author: 'Alice', downloads: 12, status: st, createdAt: now, itemCount: items.length, items, ...extra });
      const db = [mk('aaaaaaaaaaaa', 'Лёгкая сборка', 'approved'), mk('bbbbbbbbbbbb', 'Ещё одна', 'approved', { downloads: 3 })], mine = [mk('cccccccccccc', 'Моя сборка', 'pending')], queue = [mk('dddddddddddd', 'На проверке', 'pending', { reports: 2 })]; window.__cm = { db, mine, queue, calls: [] };
      return {
        'backend:status': () => ({ configured: true, signedIn: true, owner: true, uid: 'mc-x', error: '', host: 'sa.example' }),
        'backend:call': ({ name, data }) => { window.__cm.calls.push([name, data]); switch (name) {
          case 'communityList': return { ok: true, packs: db.filter(p => !data.q || p.title.toLowerCase().includes(String(data.q).toLowerCase())).map(p => ({ ...p, items: undefined })), more: false };
          case 'communityGet': { const p = [...db, ...mine, ...queue].find(x => x.id === data.id); if (!p) throw new Error('err:fbNotFound'); return { ok: true, pack: p }; }
          case 'communityMine': return { ok: true, packs: mine }; case 'communityPublish': mine.unshift(mk('eeeeeeeeeeee', data.title, 'pending')); return { ok: true, id: 'eeeeeeeeeeee' };
          case 'communityReport': return { ok: true, hidden: false }; case 'communityDownload': return { ok: true, counted: true };
          case 'communityDelete': return { ok: true }; case 'ownerCommunityQueue': return { ok: true, packs: queue.slice() };
          case 'ownerCommunityApprove': case 'ownerCommunityReject': queue.length = 0; return { ok: true };
        } return {}; },
        'community:export': () => ({ name: 'Моя сборка', mcVersion: '1.20.1', loader: 'fabric', items, skipped: 1 }),
        'community:resolve': o => ({ items: o.items.map(i => ({ project: 'AANobbMI', type: i.type, name: i.name })), missing: [] })
      };
    })() : {}),
    'launcher:check': () => ({ available: false, current: '1.7.0' }), 'app:pendingLink': () => null
  };
  window.sa = {
    call: async (name, arg) => { const f = F[name]; if (f) return f(arg); console.log('[preview] нет данных для', name, arg); return []; },
    on: () => () => {}
  };
})();
