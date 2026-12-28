// Makes formsignal.mjs (for bundlers) and demo.html from formsignal.js.
const fs = require('fs');
const path = require('path');
const file = name => path.join(__dirname, name);

const source = fs.readFileSync(file('formsignal.js'), 'utf8');
const version = require('./package.json').version;
if (!source.includes(`var VERSION = '${version}'`) || !source.includes(`FormSignal ${version} `)) {
  throw new Error(`formsignal.js does not say version ${version}`);
}

const start = '(function (root, factory) {';
const body = "})(typeof window !== 'undefined' ? window : this, function (win) {";
const end = '});';
const from = source.indexOf(start);
const to = source.indexOf(body);
const code = source.trimEnd();
if (from < 0 || to < from || !code.endsWith(end)) throw new Error('The wrapper in formsignal.js has changed');

fs.writeFileSync(file('formsignal.mjs'),
  source.slice(0, from) +
  'export const FormSignal = /* @__PURE__ */ (function (win) {' +
  code.slice(to + body.length, -end.length) +
  "})(typeof window !== 'undefined' ? window : undefined);\n");

fs.writeFileSync(file('demo.html'),
  fs.readFileSync(file('demo.src.html'), 'utf8').replace('/*FORMSIGNAL*/', () => source));
