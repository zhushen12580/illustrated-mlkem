import './style.css';
import { bytesToHex } from '@noble/hashes/utils.js';
import { DEFAULT, defaultInput, runExchange, type ExchangeInput } from './exchange';
import { initView, render } from './view';

// Decision 9; the random-seed case arrives with the seed inputs.
const kgSource = ({ d, z }: ExchangeInput) =>
  bytesToHex(d) === DEFAULT.d && bytesToHex(z) === DEFAULT.z
    ? `来源：NIST ACVP ML-KEM-keyGen-FIPS203 tcId=${DEFAULT.keygenTcId}`
    : '来源：手动输入的种子';

initView();
const r = runExchange(defaultInput());
render(r);
document.getElementById('kg-source')!.textContent = kgSource(r.input);
