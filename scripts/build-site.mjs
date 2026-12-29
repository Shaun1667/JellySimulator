// 배포용: 사이트에 필요한 파일만 dist/ 로 모은다 (Cloudflare Pages 의 빌드 명령)
import { cp, mkdir, rm, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const FILES = ['index.html', 'css', 'js', ...['operators', 'enemies', 'ranges', 'roguelike'].map((n) => `data/${n}.json`)];

for (const f of FILES) await access(join(ROOT, f)); // 하나라도 없으면 배포를 멈춘다
await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'data'), { recursive: true });
for (const f of FILES) await cp(join(ROOT, f), join(OUT, f), { recursive: true });
console.log(`dist/ 준비 완료: ${FILES.join(', ')}`);
