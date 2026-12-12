import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../vite.config';

describe('smoke', () => {
  it('serves under the Pages sub-path', () => {
    expect(config.base).toBe('/illustrated-mlkem/');
  });

  it('Pages workflow builds main and deploys dist', () => {
    const wf = readFileSync('.github/workflows/pages.yml', 'utf8');
    expect(wf).toMatch(/push:\s+branches: \[main\]/);
    for (const s of ['pages: write', 'id-token: write', 'npm ci', 'npm run build', 'path: dist', 'actions/upload-pages-artifact@', 'actions/deploy-pages@']) {
      expect(wf).toContain(s);
    }
  });

  // PowerShell parses `<` as a redirection operator, so a pasted `<placeholder>` fails before the command runs.
  it('README PowerShell blocks paste cleanly', () => {
    const blocks = [...readFileSync('README.md', 'utf8').matchAll(/```powershell\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) expect(b).not.toContain('<');
  });

  // The repository goes public together with Pages; before that, cloning it fails with HTTP 401 for readers.
  it('READMEs offer git clone only once the hosted demo link is live', () => {
    for (const f of ['README.md', 'README.zh-CN.md']) {
      const md = readFileSync(f, 'utf8');
      if (md.includes('](https://zhushen12580.github.io/illustrated-mlkem/)')) continue;
      const blocks = [...md.matchAll(/```powershell\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
      for (const b of blocks) expect(b, f).not.toContain('git clone');
    }
  });

  it('READMEs link the live demo at the top and keep local steps', () => {
    const live = 'https://zhushen12580.github.io/illustrated-mlkem/';
    for (const f of ['README.md', 'README.zh-CN.md']) {
      const md = readFileSync(f, 'utf8');
      expect(md.split(/\r?\n/).slice(0, 10).join('\n'), f).toContain(`[${live}](${live})`);
      for (const s of ['not online yet', 'not public yet', '尚未上线', '还没有公开']) expect(md, f).not.toContain(s);
      for (const s of ['git clone https://github.com/zhushen12580/illustrated-mlkem.git', 'npm run dev', 'http://localhost:5173/illustrated-mlkem/']) {
        expect(md, f).toContain(s);
      }
    }
  });
});
