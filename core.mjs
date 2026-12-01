import { Chess, DEFAULT_POSITION } from './chess.mjs';

export const DEMO = `[Event "A night at the opera"]
[Site "Paris"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke & Count"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5
6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6
15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

export const CLASSES = {
  forced: { label: 'إجبارية', color: '#8797ad', symbol: '•' },
  best: { label: 'الأفضل', color: '#35b5a0', symbol: '★' },
  excellent: { label: 'ممتازة', color: '#5caaa1', symbol: '✓' },
  good: { label: 'جيدة', color: '#7c9b6a', symbol: '•' },
  inaccuracy: { label: 'غير دقيقة', color: '#d8a441', symbol: '?!' },
  mistake: { label: 'خطأ', color: '#df8545', symbol: '?' },
  blunder: { label: 'خطأ فادح', color: '#e56569', symbol: '??' }
};

export function parsePgn(text, { finishedOnly = true } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('أضف نص المباراة أو ملف PGN أولًا.');
  if (text.length > 2_000_000) throw new Error('ملف كبير جدًا. استورد مباراة واحدة بحجم أقل من ٢ ميجابايت.');
  if ((text.match(/\[Event\s+"/g) || []).length > 1) throw new Error('الملف يحتوي على أكثر من مباراة. صدّر مباراة واحدة فقط.');
  const chess = new Chess();
  try { chess.loadPgn(text.replace(/^\uFEFF/, '').trim()); }
  catch { throw new Error('تعذّر قراءة النقلات. تأكد أن الملف PGN صحيح وأن النقلات قانونية.'); }
  const headers = chess.getHeaders();
  if (headers.Variant && !['standard', 'chess', 'normal'].includes(headers.Variant.toLowerCase())) throw new Error('الإصدار الحالي يدعم الشطرنج القياسي فقط.');
  const moves = chess.history({ verbose: true });
  if (!moves.length) throw new Error('المباراة لا تحتوي على نقلات. لتحليل وضعية استخدم تبويب FEN / صورة.');
  if (moves.length > 800) throw new Error('الحد الأقصى ٤٠٠ نقلة كاملة لكل مباراة.');
  let result = headers.Result || '*';
  if (result === '*' && chess.isCheckmate()) result = chess.turn() === 'w' ? '0-1' : '1-0';
  else if (result === '*' && chess.isDraw()) result = '1/2-1/2';
  if (finishedOnly && !['1-0', '0-1', '1/2-1/2'].includes(result)) throw new Error('هذه المباراة غير منتهية (Result *). الأداة مخصصة لمراجعة المباريات بعد نهايتها.');
  headers.Result = result;
  return { pgn: text.trim(), headers, moves, fens: [moves[0].before || DEFAULT_POSITION, ...moves.map(m => m.after)], result };
}

export function parsePosition(fen) {
  try {
    const c = new Chess(fen.trim());
    const pieces = c.board().flat().filter(Boolean), other = c.turn() === 'w' ? 'b' : 'w';
    const king = pieces.find(p => p.type === 'k' && p.color === other);
    if (!king || c.isAttacked(king.square, c.turn())) throw new Error('Illegal previous king check');
    for (const color of ['w','b']) if (pieces.filter(p=>p.color===color).length>16 || pieces.filter(p=>p.color===color&&p.type==='p').length>8) throw new Error('Too many pieces');
    const castling = c.fen().split(' ')[2];
    for (const [right,color,k,r] of [['K','w','e1','h1'],['Q','w','e1','a1'],['k','b','e8','h8'],['q','b','e8','a8']]) {
      if (castling.includes(right) && (c.get(k)?.type!=='k'||c.get(k)?.color!==color||c.get(r)?.type!=='r'||c.get(r)?.color!==color)) throw new Error('Invalid castling rights');
    }
    return c.fen();
  }
  catch { throw new Error('الوضعية غير صالحة. يجب وجود ملك واحد لكل لون وعدم وضع بيدق على الصف الأول أو الثامن.'); }
}

export function parseInfo(line, fen) {
  if (!line.startsWith('info ') || !line.includes(' score ') || /(?:lowerbound|upperbound)/.test(line)) return null;
  const mpv = line.match(/\bmultipv (\d+)/);
  if (mpv && mpv[1] !== '1') return null;
  const score = line.match(/\bscore (cp|mate) (-?\d+)/);
  if (!score) return null;
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  const val = Number(score[2]);
  const mate = score[1] === 'mate' ? val * sign : null;
  const cp = score[1] === 'cp' ? val * sign : (val > 0 ? 1 : -1) * sign * 100000;
  return { cp, mate, depth: Number(line.match(/\bdepth (\d+)/)?.[1] || 0), nodes: Number(line.match(/\bnodes (\d+)/)?.[1] || 0), pv: line.match(/\bpv (.+)$/)?.[1]?.trim().split(/\s+/) || [] };
}

export function terminalEvaluation(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: c.turn() === 'w' ? -100000 : 100000, mate: 0, depth: 0, nodes: 0, pv: [], terminal: true };
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isDrawByFiftyMoves()) return { cp: 0, mate: null, depth: 0, nodes: 0, pv: [], terminal: true };
  return null;
}

export const expected = cp => 100 / (1 + Math.exp(-Math.max(-10000, Math.min(10000, cp)) / 250));
export function classify(move, before, after) {
  const sign = move.color === 'w' ? 1 : -1;
  const loss = Math.max(0, expected(before.cp * sign) - expected(after.cp * sign));
  const cpLoss = Math.max(0, (before.cp - after.cp) * sign);
  const uci = move.from + move.to + (move.promotion || '');
  const forced = new Chess(move.before).moves().length === 1;
  const type = forced ? 'forced' : before.pv[0] === uci ? 'best' : loss < 1.5 ? 'excellent' : loss < 4 ? 'good' : loss < 9 ? 'inaccuracy' : loss < 18 ? 'mistake' : 'blunder';
  return { type, loss, cpLoss, accuracy: 100 * Math.exp(-loss / 25), bestUci: before.pv[0] || null };
}

export function summarize(game, evaluations) {
  const annotated = game.moves.map((m, i) => evaluations[i] && evaluations[i + 1] ? classify(m, evaluations[i], evaluations[i + 1]) : null);
  const sides = {};
  for (const color of ['w', 'b']) {
    const list = annotated.filter((a, i) => a && game.moves[i].color === color);
    sides[color] = { accuracy: list.length ? list.reduce((s, a) => s + a.accuracy, 0) / list.length : null, acpl: list.length ? list.reduce((s, a) => s + Math.min(1000, a.cpLoss), 0) / list.length : null, count: list.length, counts: Object.fromEntries(Object.keys(CLASSES).map(k => [k, list.filter(a => a.type === k).length])) };
  }
  return { annotated, sides };
}

export function pvToSan(fen, pv, max = 8) {
  const c = new Chess(fen), result = [];
  for (const uci of pv.slice(0, max)) {
    try { const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); result.push({ san: m.san, fen: c.fen(), uci }); }
    catch { break; }
  }
  return result;
}

export function annotatedPgn(game, evaluations) {
  const c = new Chess(game.fens[0]);
  for (const [key, value] of Object.entries(game.headers)) c.setHeader(key, value);
  const summary = summarize(game, evaluations);
  game.moves.forEach((m, i) => {
    c.move({ from: m.from, to: m.to, promotion: m.promotion });
    const e = evaluations[i + 1], a = summary.annotated[i];
    if (e && a) {
      const val = e.mate === null ? (e.cp / 100).toFixed(2) : `#${e.mate}`;
      const best = pvToSan(m.before, evaluations[i].pv, 1)[0]?.san || '—';
      c.setComment(`[%eval ${val}] Naqla: ${a.type}; best ${best}; depth ${e.depth}`);
    }
  });
  return c.pgn({ maxWidth: 90 });
}

export function formatScore(e) {
  if (!e) return '—';
  if (e.mate !== null) return e.mate === 0 ? (e.cp > 0 ? '+M' : '−M') : `${e.mate > 0 ? '+' : '−'}M${Math.abs(e.mate)}`;
  return `${e.cp >= 0 ? '+' : '−'}${(Math.abs(e.cp) / 100).toFixed(2)}`;
}
