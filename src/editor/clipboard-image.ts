import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Limite de la imagen decodificada: evita diagramas imposibles de guardar. */
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export class ClipboardImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClipboardImageError';
  }
}

export interface ClipboardImage {
  dataUri: string;
  width: number;
  height: number;
}

/**
 * Lee la imagen del portapapeles y la devuelve como PNG en un data URI.
 * En Windows se usa PowerShell en modo STA, que es el unico que ve el
 * portapapeles del escritorio; en otros sistemas no hay una via garantizada.
 */
export async function readClipboardImage(): Promise<ClipboardImage> {
  if (process.platform !== 'win32') {
    throw new ClipboardImageError(
      'Pegar imagenes del portapapeles esta disponible en Windows. En tu sistema usa Arrange > Insert > Image.',
    );
  }

  let stdout: string;
  try {
    const result = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', POWERSHELL_SCRIPT],
      {
        timeout: 20000,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        encoding: 'utf8',
      },
    );
    stdout = result.stdout;
  } catch (error) {
    throw new ClipboardImageError(
      `No se pudo leer el portapapeles: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return parseClipboardImageOutput(stdout);
}

/**
 * Convierte la salida JSON de PowerShell en una imagen validada. Se exporta
 * aparte para poder probar el analisis sin tocar el portapapeles real.
 */
export function parseClipboardImageOutput(stdout: string): ClipboardImage {
  const text = stdout.replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new ClipboardImageError('No se pudo leer el portapapeles.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ClipboardImageError('El portapapeles devolvio un resultado inesperado.');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new ClipboardImageError('El portapapeles devolvio un resultado inesperado.');
  }

  const record = parsed as { empty?: unknown; width?: unknown; height?: unknown; data?: unknown };
  if (record.empty === true) {
    throw new ClipboardImageError(
      'No hay ninguna imagen en el portapapeles. Copia una captura con Win+Shift+S e intentalo de nuevo.',
    );
  }

  const width = Number(record.width);
  const height = Number(record.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new ClipboardImageError('La imagen del portapapeles tiene un tamano no valido.');
  }

  if (typeof record.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(record.data)) {
    throw new ClipboardImageError('La imagen del portapapeles no tiene un formato valido.');
  }

  const bytes = Buffer.from(record.data, 'base64');
  if (bytes.length < 8) {
    throw new ClipboardImageError('La imagen del portapapeles esta vacia.');
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ClipboardImageError(
      'La imagen del portapapeles es demasiado grande. Recorta la captura e intentalo de nuevo.',
    );
  }

  // Firma PNG: PowerShell siempre guarda la imagen en este formato.
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (!isPng) {
    throw new ClipboardImageError('El portapapeles no contiene una imagen PNG valida.');
  }

  return {
    dataUri: `data:image/png;base64,${record.data}`,
    width,
    height,
  };
}

const POWERSHELL_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::ASCII
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$img = $null
for ($i = 0; $i -lt 6 -and $null -eq $img; $i++) {
  try {
    $img = [System.Windows.Forms.Clipboard]::GetImage()
  } catch {
    Start-Sleep -Milliseconds 120
  }
}

if ($null -eq $img) {
  [Console]::Out.Write('{"empty":true}')
  exit 0
}

try {
  $max = 1600.0
  $scale = [Math]::Min(1.0, [Math]::Min($max / $img.Width, $max / $img.Height))
  $w = [int][Math]::Max(1, [Math]::Round($img.Width * $scale))
  $h = [int][Math]::Max(1, [Math]::Round($img.Height * $scale))

  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($img, 0, 0, $w, $h)
  $g.Dispose()

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()

  $b64 = [Convert]::ToBase64String($ms.ToArray())
  $ms.Dispose()

  [Console]::Out.Write('{"width":' + $w + ',"height":' + $h + ',"data":"' + $b64 + '"}')
} finally {
  if ($null -ne $img) { $img.Dispose() }
}
`;
