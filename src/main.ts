import './style.css';
import { defaultInput, runExchange } from './exchange';
import { initView, render } from './view';

initView();
render(runExchange(defaultInput()));
