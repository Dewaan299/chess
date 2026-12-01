import { parseInfo, terminalEvaluation } from './core.mjs';
export const PRESETS = {
  quick: { label: 'سريع', nodes: 16000, ms: 1000 },
  balanced: { label: 'متوازن', nodes: 80000, ms: 2500 },
  deep: { label: 'عميق', nodes: 350000, ms: 6500 }
};
export class LocalEngine {
  constructor(workerFactory = () => new Worker(new URL('./engine/stockfish-19-lite-single.js', import.meta.url))) {
    this.workerFactory = workerFactory;
    this.worker = null;
    this.listeners = new Set();
    this.pending = null;
  }
  async init() {
    if (this.worker) return;
    if (typeof WebAssembly === 'undefined') throw new Error('هذا المتصفح لا يدعم WebAssembly. استخدم إصدارًا حديثًا من Chrome أو Safari.');
    const w = this.worker = this.workerFactory();
    w.onmessage = event => { for (const line of String(event.data).split('\n')) for (const listener of [...this.listeners]) listener(line); };
    w.onerror = () => this.destroy(new Error('تعذّر تشغيل المحرك. افتح التطبيق من خادم محلي أو HTTPS وتأكد من وجود ملفات المحرك.'));
    await this.waitFor('uciok', () => w.postMessage('uci'), 30000);
    w.postMessage('setoption name Hash value 32');
    w.postMessage('setoption name UCI_AnalyseMode value true');
    await this.waitFor('readyok', () => w.postMessage('isready'));
  }
  waitFor(prefix, action, timeout = 15000) {
    return new Promise((resolve, reject) => {
      let timer;
      const clean = () => { clearTimeout(timer); this.listeners.delete(listener); if (this.pending === fail) this.pending = null; };
      const fail = e => { clean(); reject(e); };
      const listener = line => { if (line.startsWith(prefix)) { clean(); resolve(line); } };
      this.pending = fail; this.listeners.add(listener);
      timer = setTimeout(() => { fail(new Error('المحرك استغرق وقتًا أطول من المتوقع. جرّب التحليل السريع.')); this.destroy(); }, timeout);
      try { action(); } catch (e) { fail(e); }
    });
  }
  async evaluate(fen, preset = 'balanced') {
    const terminal = terminalEvaluation(fen);
    if (terminal) return terminal;
    const p = PRESETS[preset] || PRESETS.balanced;
    let latest = null;
    const collect = line => { const data = parseInfo(line, fen); if (data) latest = data; };
    this.listeners.add(collect);
    try {
      const result = await this.waitFor('bestmove ', () => {
        this.worker.postMessage(`position fen ${fen}`);
        this.worker.postMessage(`go nodes ${p.nodes} movetime ${p.ms}`);
      }, p.ms + 15000);
      if (!latest) throw new Error('المحرك لم يرجع تقييمًا لهذه الوضعية.');
      const best = result.split(' ')[1];
      if (best && best !== '(none)' && best !== '0000') latest.pv[0] = best;
      return latest;
    } finally { this.listeners.delete(collect); }
  }
  destroy(reason = new DOMException('تم إيقاف التحليل.', 'AbortError')) {
    const reject = this.pending; this.pending = null;
    this.worker?.terminate(); this.worker = null; this.listeners.clear(); reject?.(reason);
  }
}
