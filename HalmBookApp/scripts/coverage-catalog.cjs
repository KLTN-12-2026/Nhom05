// Tạo danh mục tin cậy từ đúng bộ phân tích và quy ước offset của APP.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = path.join(__dirname, '../../HalmBookBE/src/main/resources');
const cache = new Map();
function load(name) {
  if (cache.has(name)) return cache.get(name);
  if (name === 'pako') return require(name);
  if (['./apiService', 'react-native', 'expo-file-system/legacy', '@react-native-async-storage/async-storage'].includes(name)) return {};
  const source = fs.readFileSync(path.join(__dirname, '../src/ux-ui', name + '.ts'), 'utf8');
  const js = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  new Function('require', 'exports', js)(load, exports);
  cache.set(name, exports);
  return exports;
}
const lines = [];
for (const file of fs.readdirSync(path.join(root,'catalog-books')).filter(f => f.endsWith('.epub')).sort()) {
  const bytes = fs.readFileSync(path.join(root,'catalog-books',file));
  const id = path.basename(file,'.epub');
  const doc = load('./catalogContentService').parseDocument(id,'rental','EPUB',bytes,id,'');
  const basis = load('./readerCoverage').coverageBasis('catalog',doc);
  if (basis) lines.push([id, doc.version, basis.total, crypto.createHash('sha256').update(bytes).digest('hex')].join('\t'));
}
const target = path.join(root,'coverage-catalog-v1.tsv');
const output = lines.join('\n') + '\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n') !== output) throw Error('Danh mục độ bao phủ cần được tạo lại.');
} else fs.writeFileSync(target, output);
console.log('Đã đối chiếu ' + lines.length + ' EPUB.');
