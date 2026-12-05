// Pruebas del lector de imagenes del portapapeles: analisis y validacion de
// la salida de PowerShell, sin tocar el portapapeles real.
// Ejecuta sobre out/:  npx tsc && node scripts/test-clipboard-image.cjs
const assert = require('node:assert/strict');
const path = require('node:path');

const clipboard = require(path.join(__dirname, '..', 'out', 'editor', 'clipboard-image.js'));

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('convierte la salida de PowerShell en un data URI PNG', () => {
  const image = clipboard.parseClipboardImageOutput(
    JSON.stringify({ width: 640, height: 480, data: PNG_BASE64 }),
  );

  assert.equal(image.width, 640);
  assert.equal(image.height, 480);
  assert.equal(image.dataUri, `data:image/png;base64,${PNG_BASE64}`);
});

test('acepta un BOM al inicio de la salida', () => {
  const image = clipboard.parseClipboardImageOutput(
    '\uFEFF' + JSON.stringify({ width: 10, height: 20, data: PNG_BASE64 }),
  );
  assert.equal(image.width, 10);
});

test('explica cuando el portapapeles no tiene una imagen', () => {
  assert.throws(
    () => clipboard.parseClipboardImageOutput('{"empty":true}'),
    (error) =>
      error instanceof clipboard.ClipboardImageError && /No hay ninguna imagen/.test(error.message),
  );
});

test('rechaza una salida que no es JSON', () => {
  assert.throws(
    () => clipboard.parseClipboardImageOutput('no es json'),
    clipboard.ClipboardImageError,
  );
});

test('rechaza dimensiones invalidas', () => {
  assert.throws(
    () => clipboard.parseClipboardImageOutput(JSON.stringify({ width: 0, height: 10, data: PNG_BASE64 })),
    clipboard.ClipboardImageError,
  );
  assert.throws(
    () => clipboard.parseClipboardImageOutput(JSON.stringify({ width: 10, height: -2, data: PNG_BASE64 })),
    clipboard.ClipboardImageError,
  );
});

test('rechaza datos que no son una imagen PNG', () => {
  const notPng = Buffer.from('hola mundo', 'utf8').toString('base64');
  assert.throws(
    () => clipboard.parseClipboardImageOutput(JSON.stringify({ width: 4, height: 4, data: notPng })),
    (error) => /PNG valida/.test(error.message),
  );
});

test('rechaza un data URI mal formado', () => {
  assert.throws(
    () => clipboard.parseClipboardImageOutput(JSON.stringify({ width: 4, height: 4, data: '***' })),
    clipboard.ClipboardImageError,
  );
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
  console.log(failures === 0 ? '\nPortapapeles OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
