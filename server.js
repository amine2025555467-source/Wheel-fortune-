/* La Roue des Mots : jeu multijoueur en un seul fichier.
   npm install express@4.21.2 socket.io@4.8.1  puis  node server.js */
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const app = express(), server = http.createServer(app), io = new Server(server, { maxHttpBufferSize: 1e4 });

/* ===== Énigmes : moteur local (sujets × actions × lieux) ===== */
const BANK = {
 'Animaux': 'Un vieux lion,Une girafe curieuse,Un pingouin frileux,Une loutre joyeuse,Un hibou savant|fait la sieste,cherche son repas,observe les visiteurs,joue à cache-cache|près de la rivière,sous un grand arbre,au coucher du soleil,derrière les rochers',
 'Nature': 'Une cascade,Un arc-en-ciel,Une brume légère,Un orage,Une aurore boréale|apparaît,surprend les promeneurs,illumine le paysage,se reflète|au-dessus du lac,dans la vallée,près du volcan,sur la forêt',
 'Voyages': 'Un touriste perdu,Une famille ravie,Un photographe,Une randonneuse,Un capitaine|admire la vue,prend le train,consulte la carte,achète un souvenir|à Venise,au Japon,en Islande,à Marrakech',
 'Gastronomie': 'Un chef étoilé,Une boulangère,Un apprenti pâtissier,Ma grand-mère,Un gourmand|prépare une tarte aux pommes,goûte la ratatouille,flambe des crêpes,pétrit la pâte|pour le dîner,avec passion,en chantant,avant la fête',
 'Sport': 'Une gardienne de but,Un marathonien,Une judokate,Un nageur,Une cycliste|bat son record,salue le public,reprend son souffle,gagne la finale|sous la pluie,avec le sourire,devant ses supporters,à la dernière seconde',
 'Musique': 'Un violoniste,Une chanteuse,Un batteur,Un chef d\'orchestre,Une pianiste|répète un morceau,accorde son instrument,improvise une mélodie,salue la salle|avant le concert,sous les projecteurs,dans le métro,au festival',
 'Sciences': 'Une astronome,Un chimiste,Une biologiste,Un physicien,Une géologue|note ses résultats,vérifie une hypothèse,règle son appareil,fait une découverte|au laboratoire,en pleine nuit,sur la banquise,avec son équipe',
 'Informatique': 'Une développeuse,Un administrateur réseau,Un étudiant,Une testeuse,Un robot|corrige un bogue,sauvegarde les fichiers,redémarre le serveur,met à jour le logiciel|avant la réunion,un vendredi soir,sans paniquer,avec méthode',
 'Cinéma et séries': 'La réalisatrice,Le cascadeur,Une figurante,Le scénariste,L\'actrice principale|répète la scène,relit le dialogue,attend le clap,rate son entrée|sur le plateau,dans le décor,devant la caméra,en coulisses',
 'Mystères et énigmes': 'Un détective,Une voyante,Un majordome,Une archéologue,Un inconnu masqué|découvre un passage secret,déchiffre un message codé,suit des empreintes,ouvre un vieux coffre|à minuit,dans le manoir,sous la pyramide,sans faire de bruit',
 'Expressions françaises': 'Avoir un chat dans la gorge;Poser un lapin;Tomber dans les pommes;Avoir la tête dans les nuages;Mettre les pieds dans le plat;Coûter les yeux de la tête;Avoir un poil dans la main;Raconter des salades;Donner sa langue au chat;Se faire rouler dans la farine;Avoir le coeur sur la main;Couper les cheveux en quatre;Être dans la lune;Les carottes sont cuites;Appeler un chat un chat;Chercher la petite bête;Avoir du pain sur la planche;Mettre son grain de sel;Tirer les vers du nez;Prendre ses jambes à son cou'
};
const CATS = Object.keys(BANK), history = [];
const pick = a => a[crypto.randomInt(a.length)];
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/Œ/g, 'OE');
const key = s => norm(s).replace(/[^A-Z0-9]/g, '');

function local(cat, level) {
  const b = BANK[cat];
  if (!b.includes('|')) return pick(b.split(';'));
  const [s, a, p] = b.split('|').map(x => x.split(','));
  return level === 1 ? pick(s) + ' ' + pick(a) : pick(s) + ' ' + pick(a) + ' ' + pick(p);
}
async function fromAI(cat, level, used) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 300, messages: [{ role: 'user', content:
      `Jeu de lettres en français. Catégorie "${cat}", difficulté ${level}/3. Propose une réponse exacte, non ambiguë, non sensible (12 à 45 caractères, sans chiffres) et un indice qui ne la contient pas. Évite : ${used.slice(-20).join('; ')}. JSON seul : {"answer":"","clue":""}` }] })
  });
  const data = await r.json();
  const j = JSON.parse(data.content.map(c => c.text || '').join('').match(/\{[\s\S]*\}/)[0]);
  if (!/^[A-Z '’\-,!?.]{8,60}$/.test(norm(j.answer))) throw new Error('réponse refusée');
  return j;
}
async function makePuzzle(r) {
  const cat = pick(r.cfg.cats), level = r.cfg.level;
  let answer, clue;
  if (process.env.ANTHROPIC_API_KEY) {
    try { ({ answer, clue } = await fromAI(cat, level, history)); } catch (e) { console.log('IA indisponible :', e.message); }
  }
  if (!answer || r.used.includes(key(answer))) {
    clue = null;
    for (let i = 0; i < 80; i++) { answer = local(cat, level); if (!r.used.includes(key(answer)) && !history.includes(answer)) break; }
  }
  r.used.push(key(answer)); history.push(answer); if (history.length > 300) history.shift();
  const words = answer.split(' ');
  return { cat, answer, clues: [clue || words.length + ' mots à trouver', 'Premier mot : ' + words[0], 'Initiales : ' + words.map(w => w[0]).join(' · ')] };
}

/* ===== Salles et règles ===== */
const rooms = new Map();
const VOWELS = 'AEIOUY', VCOST = 250, HCOST = 200, SPIN_MS = 4800;
const cells = c => ['100', '500', '200', 'Faillite', '300', '750', 'Passe', '100', '1000', '200', 'Tour +', '500', '1500', '300', 'Jackpot']
  .filter(x => !c.off.includes(x));
const clamp = (v, a, b, d) => Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : d;
const clean = n => String(n || '').replace(/[<>&"'`]/g, '').trim().slice(0, 14) || 'Joueur';
const cur = r => r.players[r.turn];

function send(r) {
  const z = r.puzzle;
  const base = {
    code: r.code, state: r.state, host: r.host, cfg: r.cfg, cats: CATS, round: r.round, msg: r.msg, phase: r.phase, wheel: cells(r.cfg), spin: r.spin,
    left: r.deadline ? Math.max(0, r.deadline - Date.now()) : 0, turn: cur(r)?.id, used: r.letters, clues: z ? z.clues.slice(0, r.hints) : [], cat: z?.cat,
    board: z ? [...z.answer].map(ch => /[A-Z]/.test(norm(ch)) && r.state === 'play' && !r.letters.includes(norm(ch)[0]) ? '_' : ch).join('') : '',
    players: r.players.map(({ id, name, av, score, pot, extra, on }) => ({ id, name, av, score, pot, extra, on }))
  };
  r.players.forEach(p => p.sock?.emit('state', { ...base, me: p.id }));
}
function arm(r, ms = r.cfg.time * 1000) {
  clearTimeout(r.timer);
  r.deadline = Date.now() + ms;
  r.timer = setTimeout(() => { r.msg = 'Temps écoulé !'; next(r); send(r); }, ms);
}
function next(r, keep) {
  const p = cur(r);
  r.phase = 'spin';
  if (!keep && p?.extra && p.on) { p.extra--; r.msg += ' Tour supplémentaire utilisé.'; }
  else if (!keep) for (let i = 1; i <= r.players.length; i++) {
    const n = (r.turn + i) % r.players.length;
    if (r.players[n].on) { r.turn = n; break; }
  }
  arm(r);
}
async function newRound(r) {
  clearTimeout(r.timer); r.state = 'loading'; r.msg = 'Préparation de l’énigme…'; r.deadline = 0; send(r);
  const z = await makePuzzle(r);
  if (rooms.get(r.code) !== r || r.state !== 'loading') return;
  Object.assign(r, { puzzle: z, round: r.round + 1, letters: [], hints: 0, state: 'play', phase: 'spin', msg: 'Catégorie : ' + z.cat });
  r.players.forEach(p => p.pot = 0);
  // Lettres offertes : plus en mode facile ou rapide, moins à plusieurs
  const free = Math.max(0, (3 - r.cfg.level) + (r.cfg.fast ? 2 : 0) - (r.players.length > 4 ? 1 : 0));
  const pool = [...new Set(norm(z.answer).replace(/[^A-Z]/g, ''))].filter(l => !VOWELS.includes(l));
  for (let i = 0; i < free && pool.length > 3; i++) r.letters.push(pool.splice(crypto.randomInt(pool.length), 1)[0]);
  r.turn = (r.round - 1) % r.players.length;
  next(r, r.players[r.turn].on); send(r);
}
function win(r, p) {
  clearTimeout(r.timer);
  const gain = p.pot + 500;
  p.score += gain; r.deadline = 0;
  r.msg = `${p.name} trouve l’énigme et gagne ${gain} points !`;
  const over = r.round >= r.cfg.rounds || (r.cfg.target && p.score >= r.cfg.target);
  r.state = over ? 'end' : 'roundEnd';
  if (!over) r.timer = setTimeout(() => newRound(r), 8000);
}
function spin(r) {
  const list = cells(r.cfg), index = crypto.randomInt(list.length);
  r.spin = { n: (r.spin?.n || 0) + 1, index };
  r.phase = 'spinning'; r.msg = 'La roue tourne…'; clearTimeout(r.timer); r.deadline = 0;
  r.timer = setTimeout(() => {
    const p = cur(r), c = list[index];
    r.msg = `${p.name} : ${c}.`;
    if (c === 'Faillite') { p.pot = 0; next(r); }
    else if (c === 'Passe') next(r);
    else {
      if (c === 'Tour +') { p.extra = 1; r.phase = 'spin'; r.msg += ' Relancez la roue.'; }
      else { r.value = c === 'Jackpot' ? 2500 : +c; r.phase = 'letter'; r.msg += ' Choisissez une consonne.'; }
      arm(r);
    }
    send(r);
  }, SPIN_MS);
}
function letter(r, p, l) {
  if (!/^[A-Z]$/.test(l) || r.letters.includes(l)) return;
  const vowel = VOWELS.includes(l);
  if (vowel ? p.pot < VCOST : r.phase !== 'letter') return;
  if (vowel) p.pot -= VCOST;
  r.letters.push(l);
  const n = [...norm(r.puzzle.answer)].filter(c => c === l).length;
  if (!n) { r.msg = `Pas de ${l}.`; return next(r); }
  r.msg = `${n} × ${l} !`;
  if (!vowel) { p.pot += r.value * n; r.msg += ` +${r.value * n}`; r.phase = 'spin'; }
  arm(r);
}

/* ===== Événements temps réel ===== */
io.on('connection', sock => {
  let r, me, last = 0;
  const on = (ev, fn) => sock.on(ev, (d, cb) => { try { fn(d, typeof cb === 'function' ? cb : () => {}); } catch (e) { console.error(e); } });
  const attach = (room, p, cb) => {
    detach(); r = room; me = p; r.at = Date.now();
    if (p.sock && p.sock !== sock) p.sock.emit('kicked');
    p.sock = sock; p.on = true; cb({ code: r.code, token: p.token }); send(r);
  };
  const detach = leave => {
    if (!r || !me || me.sock !== sock) { r = me = null; return; }
    const room = r, p = me, turn = cur(room) === p;
    r = me = null; p.on = false; p.sock = null;
    if (leave) {
      const i = room.players.indexOf(p);
      room.players.splice(i, 1);
      if (i < room.turn) room.turn--;
      room.turn %= room.players.length || 1;
    }
    if (!room.players.length) { clearTimeout(room.timer); return rooms.delete(room.code); }
    if (room.host === p.id) room.host = (room.players.find(x => x.on) || room.players[0]).id;
    room.msg = p.name + (leave ? ' a quitté la salle.' : ' est déconnecté.');
    if (leave && room.state !== 'lobby' && room.players.length < 2) { clearTimeout(room.timer); room.state = 'end'; }
    else if (room.state === 'play' && turn) {
      if (leave) { room.phase = 'spin'; arm(room); }
      else if (room.phase !== 'spinning') arm(room, 15000); // 15 s pour revenir
    }
    send(room);
  };
  const player = (d, cb) => ({ id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), name: clean(d?.name), av: clamp(d?.av, 0, 35, 0), score: 0, pot: 0, extra: 0 });

  on('create', (d, cb) => {
    if (rooms.size >= 500) return cb({ error: 'Serveur complet.' });
    let code; do code = Array.from({ length: 5 }, () => pick('ABCDEFGHJKMNPQRSTUVWXYZ23456789')).join(''); while (rooms.has(code));
    const p = player(d);
    const room = { code, host: p.id, players: [p], state: 'lobby', turn: 0, round: 0, used: [], letters: [], msg: 'Partagez le code avec vos amis.', at: Date.now(),
      cfg: { rounds: 3, max: 6, level: 2, time: 45, target: 0, fast: false, cats: [...CATS], off: [] } };
    rooms.set(code, room); attach(room, p, cb);
  });
  on('join', (d, cb) => {
    const room = rooms.get(String(d?.code).toUpperCase().trim());
    if (!room) return cb({ error: 'Code introuvable. Vérifiez les 5 caractères.' });
    if (room.state !== 'lobby') return cb({ error: 'La partie a déjà commencé.' });
    if (room.players.length >= room.cfg.max) return cb({ error: 'Cette salle est pleine.' });
    const p = player(d); room.players.push(p); room.msg = p.name + ' arrive !'; attach(room, p, cb);
  });
  on('resume', (d, cb) => {
    const room = rooms.get(String(d?.code)), p = room?.players.find(x => x.token === d?.token);
    if (!p) return cb({ error: 'Session expirée.' });
    attach(room, p, cb);
  });
  on('leave', () => detach(true));
  on('disconnect', () => detach(false));
  const act = (ev, fn) => on(ev, d => {
    if (!r || !me || Date.now() - last < 150) return;
    last = r.at = Date.now();
    if (fn(d) !== false) send(r);
  });
  const mine = () => r.state === 'play' && r.phase !== 'spinning' && cur(r) === me;
  act('av', d => { if (r.state !== 'lobby') return false; me.av = clamp(d, 0, 35, 0); });
  act('react', d => { const i = clamp(d, 0, 4, 0); r.players.forEach(p => p.sock?.emit('react', { id: me.id, i })); return false; });
  act('cfg', d => {
    if (me.id !== r.host || r.state !== 'lobby' || !d) return false;
    const cats = CATS.filter(c => d.cats?.includes(c));
    r.cfg = { rounds: clamp(d.rounds, 1, 10, 3), max: clamp(d.max, Math.max(2, r.players.length), 6, 6), level: clamp(d.level, 1, 3, 2),
      time: clamp(d.time, 15, 120, 45), target: clamp(d.target, 0, 100000, 0), fast: !!d.fast, cats: cats.length ? cats : [...CATS],
      off: ['Faillite', 'Passe', 'Tour +', 'Jackpot'].filter(x => d.off?.includes(x)) };
  });
  act('start', () => {
    if (me.id !== r.host || !['lobby', 'end'].includes(r.state) || r.players.filter(p => p.on).length < 2) return false;
    r.players.forEach(p => Object.assign(p, { score: 0, pot: 0, extra: 0 }));
    r.round = 0; r.used = []; newRound(r); return false;
  });
  act('again', () => { if (me.id !== r.host || r.state !== 'end') return false; r.state = 'lobby'; r.puzzle = null; r.round = 0; });
  act('spin', () => { if (!mine() || r.phase !== 'spin') return false; spin(r); });
  act('letter', d => { if (!mine()) return false; letter(r, me, String(d)); });
  act('hint', () => { if (!mine() || me.pot < HCOST || r.hints >= 3) return false; me.pot -= HCOST; r.hints++; });
  act('solve', d => {
    if (!mine() || !key(d)) return false;
    if (key(d) === key(r.puzzle.answer)) win(r, me);
    else { r.msg = `${me.name} se trompe.`; next(r); }
  });
});
setInterval(() => rooms.forEach((r, c) => {
  if (Date.now() - r.at > 36e5 || (!r.players.some(p => p.on) && Date.now() - r.at > 6e5)) { clearTimeout(r.timer); rooms.delete(c); }
}), 6e4).unref?.();

/* ===== Interface ===== */
const PAGE = String.raw`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>La Roue des Mots</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>
:root{--n:#24124d;--p:#3b2175;--y:#ffc533;--c:#ff5d73;--t:#2ed3c6}
*{box-sizing:border-box;margin:0}body{font-family:'Trebuchet MS',system-ui,sans-serif;background:radial-gradient(circle at 50% 0,#5b2f9e,var(--n) 70%) fixed;color:#fff;padding:env(safe-area-inset-top) 10px env(safe-area-inset-bottom);text-align:center}
main{max-width:460px;margin:auto;padding:8px 0}h1{font-size:2.2rem;color:var(--y);text-shadow:0 4px #a3361f}h2,p{margin:8px 0}
button,input,select{font:inherit;font-size:16px;border-radius:12px;border:0;padding:11px;margin:3px}
button{background:var(--y);color:var(--n);font-weight:bold;box-shadow:0 4px #a87500;touch-action:manipulation}button:active{transform:translateY(3px);box-shadow:0 1px #a87500}button:disabled{opacity:.35}
input,select{background:#fff;color:#111;max-width:100%}.card{background:var(--p);border-radius:18px;padding:10px;margin:8px 0}
.hide{display:none!important}.grid{display:grid;grid-template-columns:repeat(6,1fr);gap:5px}
.av{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:50%;font-size:27px;animation:bob 2s ease-in-out infinite}
button.pick{padding:2px;background:none;box-shadow:none}button.sel{background:#fff}
@keyframes bob{50%{transform:translateY(-4px) rotate(5deg)}}@keyframes pop{from{transform:scale(0) rotateY(90deg)}}
.pl{display:flex;flex-wrap:wrap;justify-content:center;gap:6px}.pl div{position:relative;background:var(--p);border-radius:14px;padding:6px;min-width:96px;border:3px solid transparent}
.pl .turn{border-color:var(--y);box-shadow:0 0 16px var(--y)}.pl .off{opacity:.4}.pl i{position:absolute;top:-8px;right:2px;font-size:32px;font-style:normal;animation:pop .4s}
#wrap{position:relative;width:min(82vw,330px);margin:14px auto}#wrap:before{content:'▼';position:absolute;top:-18px;left:0;right:0;color:#fff;font-size:30px;z-index:1;text-shadow:0 3px 5px #000}
#wheel{width:100%;border-radius:50%;border:9px solid var(--y);box-shadow:0 9px 0 #a87500,0 18px 30px #0009;display:block}
.glow{animation:glow .4s 5}@keyframes glow{50%{filter:brightness(1.7) drop-shadow(0 0 20px #fff)}}
#board{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 14px}.w{display:flex;gap:3px;flex-wrap:wrap;justify-content:center}
.l{width:25px;height:34px;line-height:34px;border-radius:5px;background:#fff;color:var(--n);font-weight:bold;font-size:19px}.l.h{background:var(--t)}.l.new{animation:pop .5s}
#keys{display:grid;grid-template-columns:repeat(7,1fr)}#keys button{padding:9px 0}#keys .v{background:var(--t)}#keys .bad{background:var(--c)}
.flash{animation:flash .3s 4}@keyframes flash{50%{background:#c0102c}}.sus{color:var(--c);animation:pop .5s infinite}
canvas#fx{position:fixed;inset:0;pointer-events:none;width:100%;height:100%}
@media(prefers-reduced-motion:reduce){.av{animation:none}}
</style></head><body><main>
<div><button id="bAudio">🔊 Réglages</button><button id="bFull">⛶ Plein écran</button></div>
<div id="audio" class="card hide"><p><label><input type="checkbox" id="mOn" checked> Musique</label> <input type="range" id="mVol" max="100" value="40"></p>
<p><label><input type="checkbox" id="sOn" checked> Effets</label> <input type="range" id="sVol" max="100" value="70"></p><p><label><input type="checkbox" id="calm"> Moins d’animations</label></p></div>
<section id="home"><h1>La Roue des Mots</h1><p>De 2 à 6 amis, une roue, des énigmes.</p><button id="bNew">Créer une salle privée</button><button id="bJoin">Rejoindre une salle</button></section>
<section id="profile" class="hide"><h2 id="pTitle"></h2><input id="code" placeholder="Code de la salle" maxlength="5" autocapitalize="characters"><input id="name" placeholder="Votre pseudo" maxlength="14">
<div id="gallery" class="grid card"></div><p>Les 6 derniers avatars se débloquent en gagnant une partie.</p><button id="bGo">Entrer</button><button id="bBack">Retour</button></section>
<section id="lobby" class="hide"><h2>Code : <b id="rc"></b></h2><button id="bCopy">Copier le code</button><div id="lp" class="pl"></div><button id="bAv">Changer d’avatar</button><div id="g2" class="grid card hide"></div>
<div id="cfg" class="card"></div><button id="bStart">Démarrer la partie</button></section>
<section id="game" class="hide"><div id="scores" class="pl"></div><p id="info"></p><div class="card"><b id="cat"></b><div id="board"></div><p id="clues"></p></div>
<p id="msg" aria-live="polite"></p><div id="wrap"><canvas id="wheel" width="660" height="660"></canvas></div>
<button id="bSpin">Tourner la roue</button><button id="bHint">Indice (200)</button><p>Voyelle : 250 points de la manche</p><div id="keys"></div>
<input id="answer" placeholder="Votre réponse" autocomplete="off"><button id="bSolve">Résoudre</button><div id="reacts"></div></section>
<section id="end" class="hide"><h1 id="eTitle"></h1><p id="eMsg"></p><div id="rank"></div><button id="bAgain">Rejouer avec les mêmes amis</button></section>
<button id="bLeave" class="hide">Quitter la salle</button></main><canvas id="fx"></canvas>
<script src="/socket.io/socket.io.js"></script><script>
var $=function(i){return document.getElementById(i)},io_=io(),S=null,mode='new',av=0,rot=0,spinN=0,shown='',endAt=0,oldState='',oldMsg='';
var AV='🦊 🐼 🐸 🦁 🐵 🐧 🦉 🐙 🦄 🐲 🧙 🧚 🧛 🧜 🧞 🤖 👽 👻 🎃 🤠 🥷 🦸 🤡 👾 🐱 🐶 🐨 🐯 🦖 🦩 👑 🌟 🔥 💎 🚀 🌈'.split(' ');
var REACT=['😂','🎉','😮','😢','👏'];
function store(k,v){try{if(v===undefined)return JSON.parse(sessionStorage.getItem(k));sessionStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}
function wins(){try{return +localStorage.getItem('wins')||0}catch(e){return 0}}
function face(i){return '<span class="av" style="background:hsl('+(i*47%360)+',75%,62%)">'+AV[i]+'</span>'}
/* Audio synthétisé (WebAudio), activé au premier toucher */
var ac,mg,sg,beat=0,tune='calm',A=store('audio')||{mOn:true,mVol:40,sOn:true,sVol:70,calm:false};
function levels(){if(ac){mg.gain.value=A.mOn?A.mVol/400:0;sg.gain.value=A.sOn?A.sVol/150:0}}
function unlock(){if(ac){if(ac.state!=='running')ac.resume();return}var C=window.AudioContext||window.webkitAudioContext;if(!C)return;ac=new C();mg=ac.createGain();sg=ac.createGain();mg.connect(ac.destination);sg.connect(ac.destination);levels();setInterval(music,240)}
function note(f,d,t,w,out){if(!ac)return;var o=ac.createOscillator(),g=ac.createGain(),s=ac.currentTime+(t||0);o.type=w||'triangle';o.frequency.value=f;g.gain.setValueAtTime(.5,s);g.gain.exponentialRampToValueAtTime(.001,s+d);o.connect(g);g.connect(out||sg);o.start(s);o.stop(s+d)}
function music(){if(!S||document.hidden)return;var T={calm:[262,0,330,0,392,0,330,0],spin:[392,494,587,784,587,494,440,587],sus:[110,0,117,0,110,0,117,0],win:[523,659,784,1047,784,1047,1319,1047]}[tune];var f=T[beat++%8];if(f)note(f,.22,0,'triangle',mg)}
var SFX={click:[600],join:[523,784],letter:[880,1175],gain:[523,659,784],bad:[220,165],jackpot:[523,659,784,1047,784,1047,1319],bankrupt:[392,330,262,196,98],good:[659,784,988,1319],stop:[196,392],round:[392,523,659]};
function sfx(n){SFX[n].forEach(function(f,i){note(f,.2,i*.11,n==='bad'||n==='bankrupt'?'sawtooth':'square')})}
function confetti(){if(A.calm)return;var c=$('fx'),x=c.getContext('2d'),W=c.width=innerWidth,H=c.height=innerHeight,n=0,P=[];for(var i=0;i<130;i++)P.push([Math.random()*W,-Math.random()*H,2+Math.random()*4,i*37%360]);
(function f(){x.clearRect(0,0,W,H);P.forEach(function(p){p[1]+=p[2];x.fillStyle='hsl('+p[3]+',90%,60%)';x.fillRect(p[0]+Math.sin(p[1]/30)*12,p[1],7,11)});if(++n<230)requestAnimationFrame(f);else x.clearRect(0,0,W,H)})()}
function drawWheel(list){var x=$('wheel').getContext('2d'),a=2*Math.PI/list.length,col=['#ff5d73','#2ed3c6','#8a4fff','#ff9f1c','#2f80ed'];
list.forEach(function(t,i){x.save();x.translate(330,330);x.rotate(i*a-Math.PI/2);x.beginPath();x.moveTo(0,0);x.arc(0,0,330,0,a);x.fillStyle=t==='Faillite'?'#111':t==='Jackpot'?'#ffd700':t==='Passe'?'#777':col[i%5];x.fill();x.strokeStyle='#fff';x.lineWidth=4;x.stroke();
x.rotate(a/2);x.fillStyle=t==='Jackpot'?'#111':'#fff';x.font='bold 34px Trebuchet MS';x.textAlign='right';x.textBaseline='middle';x.fillText(t,305,0);x.restore()});x.beginPath();x.arc(330,330,55,0,7);x.fillStyle='#ffc533';x.fill()}
function turnWheel(s){var n=s.wheel.length,target=360-(s.spin.index+.5)*360/n,w=$('wheel');rot+=1800+((target-rot%360)+360)%360;w.classList.remove('glow');
var live=s.phase==='spinning';w.style.transition=live?'transform 4.6s cubic-bezier(.3,.1,.15,1)':'none';w.style.transform='rotate('+rot+'deg)';
if(live){for(var t=0,g=.07;t<4.4;t+=g,g*=1.09)note(1200,.03,t,'square');setTimeout(function(){sfx('stop');w.classList.add('glow')},4600)}}
function people(s,el,big){$(el).innerHTML=s.players.map(function(p){return '<div data-id="'+p.id+'" class="'+(p.id===s.turn&&s.state==='play'?'turn ':'')+(p.on?'':'off')+'">'+face(p.av)+'<br>'+p.name+(p.id===s.host?' ★':'')+(p.id===s.me?' (vous)':'')+(big?'<br><b>'+p.score+'</b><br><small>manche : '+p.pot+(p.extra?' +1 tour':'')+'</small>':'')+'</div>'}).join('')}
function gallery(el){var max=wins()?36:30;$(el).innerHTML=AV.map(function(_,i){return '<button class="pick'+(i===av?' sel':'')+'" data-av="'+i+'" aria-label="Avatar '+(i+1)+'"'+(i<max?'':' disabled')+'>'+face(i)+'</button>'}).join('')}
function config(s){var c=s.cfg,h=s.me===s.host,d=h?'':' disabled';
function sel(k,label,vals,names){return '<p>'+label+' <select data-k="'+k+'"'+d+'>'+vals.map(function(v,i){return '<option value="'+v+'"'+(c[k]==v?' selected':'')+'>'+(names?names[i]:v)+'</option>'}).join('')+'</select></p>'}
function box(k,v,on){return '<label><input type="checkbox" data-l="'+k+'" value="'+v+'"'+(on?' checked':'')+d+'> '+v+'</label> '}
$('cfg').innerHTML='<h2>Paramètres</h2>'+sel('rounds','Manches',[1,2,3,5,7,10])+sel('max','Joueurs max',[2,3,4,5,6])+sel('level','Difficulté',[1,2,3],['Facile','Normale','Difficile'])+sel('time','Secondes par tour',[20,30,45,60,90])+sel('target','Score pour gagner',[0,3000,5000,10000,20000],['Aucun',3000,5000,10000,20000])+sel('fast','Mode',['false','true'],['Classique','Rapide'])+
'<p><b>Catégories</b><br>'+s.cats.map(function(x){return box('cats',x,c.cats.indexOf(x)>=0)}).join('')+'</p><p><b>Cases désactivées</b><br>'+['Faillite','Passe','Tour +','Jackpot'].map(function(x){return box('off',x,c.off.indexOf(x)>=0)}).join('')+'</p>'}
function show(id){['home','profile','lobby','game','end'].forEach(function(x){$(x).classList.toggle('hide',x!==id)});$('bLeave').classList.toggle('hide',id==='home'||id==='profile')}
function effects(s){var m=s.msg;if(m===oldMsg)return;oldMsg=m;
if(/Faillite/.test(m)){sfx('bankrupt');document.body.classList.add('flash');setTimeout(function(){document.body.classList.remove('flash')},1300)}
else if(/Jackpot/.test(m)){sfx('jackpot');confetti()}else if(/trouve/.test(m)){sfx('good');confetti()}else if(/Pas de|trompe|Passe|écoulé/.test(m))sfx('bad');else if(/×/.test(m)){sfx('letter');if(/\+\d/.test(m))setTimeout(function(){sfx('gain')},300)}else if(/arrive/.test(m))sfx('join');else if(/ : \d/.test(m))sfx('gain')}
io_.on('state',function(s){var prev=S;S=s;endAt=s.left?Date.now()+s.left:0;effects(s);
if(s.state!==oldState){if(s.state==='play')sfx('round');if(s.state==='end'){var top=Math.max.apply(0,s.players.map(function(p){return p.score}));if(s.players.some(function(p){return p.id===s.me&&p.score===top&&top>0})){try{localStorage.setItem('wins',wins()+1)}catch(e){}}confetti()}oldState=s.state}
tune=s.state==='end'||s.state==='roundEnd'?'win':s.phase==='spinning'?'spin':'calm';
if(s.state==='lobby'){show('lobby');$('rc').textContent=s.code;people(s,'lp');config(s);$('bStart').disabled=s.me!==s.host||s.players.length<2;$('bStart').textContent=s.me!==s.host?'L’hôte va démarrer':s.players.length<2?'En attente d’un ami…':'Démarrer la partie';return}
if(s.state==='end'){show('end');var R=s.players.slice().sort(function(a,b){return b.score-a.score});$('eTitle').textContent=R.filter(function(p){return p.score===R[0].score}).map(function(p){return p.name}).join(' et ')+' remporte la partie !';$('eMsg').textContent=s.msg+' Réponse : '+s.board;
$('rank').innerHTML=R.map(function(p,i){return '<div class="card">'+(i+1)+'. '+face(p.av)+' '+p.name+' : '+p.score+' points</div>'}).join('');$('bAgain').classList.toggle('hide',s.me!==s.host);return}
show('game');people(s,'scores',true);if(!prev||JSON.stringify(prev.wheel)!==JSON.stringify(s.wheel))drawWheel(s.wheel);
if(s.spin&&s.spin.n!==spinN){spinN=s.spin.n;turnWheel(s)}
$('cat').textContent=(s.cat||'')+' (manche '+s.round+'/'+s.cfg.rounds+')';$('msg').textContent=s.msg;$('clues').textContent=s.clues.join(' | ');
var i=0,old=shown;shown=s.board;$('board').innerHTML=s.board.split(' ').map(function(w){var h='<span class="w">'+w.split('').map(function(c){var k=i++;return '<span class="l'+(c==='_'?' h':old[k]==='_'?' new':'')+'">'+(c==='_'?'':c.toUpperCase())+'</span>'}).join('')+'</span>';i++;return h}).join('');
var me=s.players.filter(function(p){return p.id===s.me})[0],my=s.state==='play'&&s.turn===s.me&&s.phase!=='spinning',N=s.board.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
$('bSpin').disabled=!my||s.phase!=='spin';$('bHint').disabled=!my||me.pot<200||s.clues.length>2;$('bSolve').disabled=!my;
$('keys').innerHTML='ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(function(l){var v='AEIOUY'.indexOf(l)>=0,used=s.used&&s.used.indexOf(l)>=0;return '<button data-l="'+l+'" class="'+(used&&N.indexOf(l)<0?'bad':v?'v':'')+'"'+(!my||used||(v?me.pot<250:s.phase!=='letter')?' disabled':'')+'>'+l+'</button>'}).join('')});
setInterval(function(){if(!S||S.state!=='play')return;var t=Math.ceil((endAt-Date.now())/1000),who=S.players.filter(function(p){return p.id===S.turn})[0];$('info').textContent=(S.turn===S.me?'À vous de jouer':'Au tour de '+(who?who.name:''))+(endAt&&t>0?' : '+t+' s':'');var sus=endAt&&t>0&&t<=10;$('info').className=sus?'sus':'';if(sus)tune='sus'},500);
function entered(r){if(r.error){store('room',null);return alert(r.error)}store('room',r)}
io_.on('connect',function(){var r=store('room');if(r)io_.emit('resume',r,function(x){if(x.error){store('room',null);S=null;show('home')}})});
io_.on('kicked',function(){S=null;show('home')});
io_.on('react',function(d){document.querySelectorAll('[data-id="'+d.id+'"]').forEach(function(e){var i=document.createElement('i');i.textContent=REACT[d.i];e.appendChild(i);setTimeout(function(){i.remove()},1800)})});
document.addEventListener('pointerdown',unlock);
document.addEventListener('click',function(e){unlock();var b=e.target.closest('button');if(!b)return;sfx('click');var d=b.dataset;
if(d.av!==undefined){av=+d.av;if(S){io_.emit('av',av);gallery('g2')}else gallery('gallery')}else if(d.l)io_.emit('letter',d.l);else if(d.r)io_.emit('react',+d.r)});
function openP(m){mode=m;show('profile');$('pTitle').textContent=m==='new'?'Créer une salle':'Rejoindre une salle';$('code').classList.toggle('hide',m==='new');gallery('gallery')}
$('bNew').onclick=function(){openP('new')};$('bJoin').onclick=function(){openP('join')};$('bBack').onclick=function(){show('home')};
$('bGo').onclick=function(){io_.emit(mode==='new'?'create':'join',{name:$('name').value,av:av,code:$('code').value},entered)};
$('bCopy').onclick=function(){if(navigator.clipboard)navigator.clipboard.writeText(S.code)};
$('bAv').onclick=function(){gallery('g2');$('g2').classList.toggle('hide')};
$('cfg').onchange=function(){var c={cats:[],off:[]};$('cfg').querySelectorAll('select').forEach(function(x){c[x.dataset.k]=x.value});c.fast=c.fast==='true';$('cfg').querySelectorAll('input:checked').forEach(function(x){c[x.dataset.l].push(x.value)});io_.emit('cfg',c)};
['Start','Spin','Hint','Again'].forEach(function(n){$('b'+n).onclick=function(){io_.emit(n.toLowerCase())}});
$('bSolve').onclick=function(){io_.emit('solve',$('answer').value);$('answer').value=''};
$('bLeave').onclick=function(){io_.emit('leave');store('room',null);S=null;oldState='';show('home')};
$('reacts').innerHTML=REACT.map(function(r,i){return '<button data-r="'+i+'">'+r+'</button>'}).join('');
$('bAudio').onclick=function(){$('audio').classList.toggle('hide')};
['mOn','sOn','calm','mVol','sVol'].forEach(function(k){var e=$(k),p=e.type==='checkbox'?'checked':'value';e[p]=A[k];e.oninput=function(){A[k]=e[p];store('audio',A);levels()}});
$('bFull').onclick=function(){var d=document.documentElement,f=d.requestFullscreen||d.webkitRequestFullscreen;if(document.fullscreenElement)document.exitFullscreen();else if(f)f.call(d);else alert('Sur iPhone : Partager, puis « Sur l’écran d’accueil ».')};
</script></body></html>`;

app.get('/', (q, res) => res.type('html').send(PAGE));
server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Jeu prêt'));
