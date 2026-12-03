// Pruebas del formato de tests.json: lectura tolerante, forma corta y validacion
// del numero de argumentos. Ejecuta sobre out/:
//   npx tsc && node scripts/test-tests-format.cjs
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  formatCustomCase,
  parseCustomTests,
  serializeCustomTests,
  validateCustomCase,
  TestsFileError,
} = require(path.join(__dirname, '..', 'out', 'runner', 'cpp', 'tests-format.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('un archivo vacio no tiene casos', () => {
  assert.deepEqual(parseCustomTests(''), []);
  assert.deepEqual(parseCustomTests('   \n'), []);
});

test('acepta la forma corta y la forma con expected', () => {
  const cases = parseCustomTests(`[
    ["()"],
    { "input": ["([)]"], "expected": false },
    { "input": ["{[]}"], "expected": true }
  ]`);

  assert.deepEqual(cases, [
    { input: ['()'] },
    { input: ['([)]'], expected: false },
    { input: ['{[]}'], expected: true },
  ]);
});

test('expected null se conserva como salida esperada', () => {
  assert.deepEqual(parseCustomTests('[{"input":[],"expected":null}]'), [
    { input: [], expected: null },
  ]);
});

test('rechaza JSON invalido con un mensaje util', () => {
  assert.throws(() => parseCustomTests('[{"input": [}]'), TestsFileError);
  assert.throws(() => parseCustomTests('[{"input": [}]'), /JSON valido/);
});

test('rechaza archivos que no son una lista', () => {
  assert.throws(() => parseCustomTests('{"input":["()"]}'), /lista de casos/);
});

test('rechaza casos sin input', () => {
  assert.throws(() => parseCustomTests('[{"expected":true}]'), /lista de argumentos/);
  assert.throws(() => parseCustomTests('[42]'), /lista de argumentos/);
});

test('serializa con dos espacios y salto final', () => {
  const text = serializeCustomTests([{ input: ['()'], expected: true }]);
  assert.equal(text, '[\n  {\n    "input": [\n      "()"\n    ],\n    "expected": true\n  }\n]\n');
  assert.deepEqual(parseCustomTests(text), [{ input: ['()'], expected: true }]);
});

test('valida el numero de argumentos contra la firma', () => {
  const meta = {
    name: 'isValid',
    params: [{ name: 's', type: 'string' }],
    return: { type: 'boolean' },
  };

  assert.doesNotThrow(() => validateCustomCase(meta, { input: ['()'] }));
  assert.throws(
    () => validateCustomCase(meta, { input: ['()', 'extra'] }),
    /tiene 2 valor\(es\), pero isValid\(\) espera 1/,
  );
});

test('la vista de una linea usa JSON compacto', () => {
  assert.equal(formatCustomCase({ input: ['()', [1, 2], true] }), '"()", [1,2], true');
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`OK    ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FALLO ${name}\n      ${error.message}`);
    }
  }
  console.log(failures === 0 ? '\nFormato de tests OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
