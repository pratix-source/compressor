const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const wrapper = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const pagePath = path.join(root, 'dist', 'en', 'file-compressor', 'index.html');
const html = fs.readFileSync(pagePath, 'utf8');
const required = [
  '<title>Pratix Compressor – Free Online File Compression</title>',
  '<meta name="description" content="Compress code, SVG, PDF and images entirely in your browser. No upload, no server, 100% private." />',
  '<link rel="canonical" href="https://pratix.io/en/file-compressor" />',
  'hreflang="en"',
  'hreflang="x-default"',
  'id="prerendered-seo-content"',
  'FileReader',
  'compressSingleImage',
  'canvas',
];
const missing = required.filter(marker => !html.includes(marker));
if (missing.length) throw new Error(`Missing markers: ${missing.join(', ')}`);
if ((html.match(/data-prerender-hreflang="true"/g) || []).length !== 2) {
  throw new Error('Expected exactly 2 pilot hreflang links');
}
const encodedTemplate = wrapper.match(/atob\("([A-Za-z0-9+/=]+)"\)/);
if (!encodedTemplate) throw new Error('Embedded Compressor template is missing');
const sourceHtml = Buffer.from(encodedTemplate[1], 'base64').toString('utf8');
const workerTemplate = sourceHtml.match(/const _workerCode\s*=\s*`([\s\S]*?)`\s*;/);
if (!workerTemplate) throw new Error('Compressor Web Worker template is missing');
const workerCode = new vm.Script(`const _workerCode = \`${workerTemplate[1]}\`; _workerCode;`, {
  filename: 'compressor-worker-template.js',
}).runInNewContext();
new vm.Script(workerCode, { filename: 'compressor-worker.js' });
if (workerCode.includes('s = s.replace(\n\n')) throw new Error('Incomplete SVG worker replacement remains');
const workerContext = { self: { postMessage: message => { workerContext.lastMessage = message; } } };
vm.runInNewContext(workerCode, workerContext, { filename: 'compressor-worker-runtime.js' });
for (const [task, input, expected] of [
  ['html', '<main>  <h1> Test </h1> </main>', '<main><h1> Test </h1></main>'],
  ['css', 'h1 { color: red; }', 'h1{color:red}'],
  ['js', 'function add(a, b) { return a + b; }', 'function add(a,b){return a+b;}'],
  ['svg', '<svg xmlns="http://www.w3.org/2000/svg"><metadata>private</metadata><rect width="1"/></svg>', '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1"/></svg>'],
]) {
  workerContext.self.onmessage({ data: { task, input, level: 'high' } });
  if (!workerContext.lastMessage?.ok || workerContext.lastMessage.result !== expected) {
    throw new Error(`${task} worker smoke test failed: ${JSON.stringify(workerContext.lastMessage)}`);
  }
}
console.log('Static head and client-side compressor markers: passed');
