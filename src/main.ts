import './style.css';
import { bytesToHex } from '@noble/hashes/utils.js';
import { DEFAULT, parseSeed, runExchange, type ExchangeInput } from './exchange';
import { initView, render } from './view';

type Seeds = { d: string; z: string; m: string };
type Origin = 'run' | 'random' | 'reset';
const NAMES = ['d', 'z', 'm'] as const;

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const field = (k: keyof Seeds) => byId<HTMLInputElement>(`in-${k}`);
const tamperBox = () => byId<HTMLInputElement>('tamper');
const controls = () => document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('#btn-run, #btn-random, #btn-reset, #tamper');
const randomHex = () => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
const fill = (s: Seeds) => NAMES.forEach((k) => (field(k).value = s[k]));

let lastRandom: Seeds | null = null;
let shownTamper = false; // tamper state of the exchange on screen

// Decision 9.
const kgSource = ({ d, z }: ExchangeInput) => {
  const [dh, zh] = [bytesToHex(d), bytesToHex(z)];
  if (dh === DEFAULT.d && zh === DEFAULT.z) return `来源：NIST ACVP ML-KEM-keyGen-FIPS203 tcId=${DEFAULT.keygenTcId}`;
  if (dh === lastRandom?.d && zh === lastRandom.z) return '随机种子（浏览器 crypto.getRandomValues）';
  return '来源：手动输入的种子';
};

// Invalid input: inline errors only, the rendered result stays as it was.
function compute(): void {
  const parsed = NAMES.map((k) => parseSeed(k, field(k).value));
  parsed.forEach((p, i) => {
    byId(`err-${NAMES[i]}`).textContent = p.ok ? '' : p.error;
    field(NAMES[i]).setAttribute('aria-invalid', String(!p.ok));
  });
  const [d, z, m] = parsed;
  if (!d.ok || !z.ok || !m.ok) return;
  const r = runExchange({ d: d.bytes, z: z.bytes, m: m.bytes, tamper: tamperBox().checked });
  render(r);
  shownTamper = r.input.tamper;
  byId('kg-source').textContent = kgSource(r.input);
}

async function recompute(origin: Origin): Promise<void> {
  const status = byId('status');
  controls().forEach((el) => (el.disabled = true));
  status.textContent = '计算中…';
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
  try {
    if (origin === 'random') fill((lastRandom = { d: randomHex(), z: randomHex(), m: randomHex() }));
    if (origin === 'reset') {
      fill(DEFAULT);
      tamperBox().checked = false;
    }
    compute();
    status.textContent = '';
  } catch (e) {
    status.textContent = `计算失败：${e instanceof Error ? e.message : String(e)}`;
  } finally {
    // Invalid input or a failed run keeps the old result, so the switch goes back to match it.
    tamperBox().checked = shownTamper;
    controls().forEach((el) => (el.disabled = false));
  }
}

initView();
for (const [id, origin] of [['btn-run', 'run'], ['btn-random', 'random'], ['btn-reset', 'reset']] as const) {
  byId(id).addEventListener('click', () => void recompute(origin));
}
tamperBox().addEventListener('change', () => void recompute('run'));
void recompute('reset');
