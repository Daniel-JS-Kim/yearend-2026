// 게임 규칙은 apps_script/Code.gs 한 곳에만 둔다. 그 내용을 함수로 감싸 src/rules.js 로 만든다 (고치지 말 것, 자동 생성)
import { readFileSync, writeFileSync } from 'node:fs';
const code = readFileSync(new URL('../apps_script/Code.gs', import.meta.url), 'utf8');
writeFileSync(new URL('./src/rules.js', import.meta.url),
  '// 자동 생성: node build.js (원본 apps_script/Code.gs)\n' +
  'export function makeRules(SpreadsheetApp, CacheService, PropertiesService, LockService, ContentService, Logger) {\n' +
  code + '\nreturn { setup, doGet, doPost, readState, SHEETS };\n}\n');
console.log(`rules.js 생성 | ${code.length}자 | ${new Date().toTimeString().slice(0, 8)}`);
