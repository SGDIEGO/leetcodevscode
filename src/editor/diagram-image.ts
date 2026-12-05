import { inflateRawSync } from 'node:zlib';
import { DiagramFileError } from './diagram-format';

export interface DiagramImageInput {
  /** PNG en data URI, tal como lo devuelve el portapapeles. */
  dataUri: string;
  width: number;
  height: number;
}

export interface DiagramImageOptions {
  /** Limites del tamano con el que se inserta la imagen. */
  maxWidth?: number;
  maxHeight?: number;
  /** Solo para pruebas: id fijo de la celda. */
  id?: string;
}

export interface InsertedDiagramImage {
  xml: string;
  cellId: string;
  width: number;
  height: number;
  x: number;
  y: number;
}

const DEFAULT_MAX_WIDTH = 480;
const DEFAULT_MAX_HEIGHT = 560;
const DEFAULT_PAGE_WIDTH = 850;
const DEFAULT_PAGE_HEIGHT = 1100;

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? match[1] : undefined;
}

function numberAttribute(tag: string, name: string, fallback: number): number {
  const value = Number(attribute(tag, name));
  return Number.isFinite(value) ? value : fallback;
}

function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Las paginas de draw.io pueden venir comprimidas dentro de <diagram>. */
function decodePage(content: string): string {
  const text = content.trim();
  if (!text) {
    throw new DiagramFileError('La pagina del diagrama esta vacia.');
  }
  if (text.startsWith('<')) {
    return text;
  }

  try {
    const inflated = inflateRawSync(Buffer.from(text, 'base64')).toString('utf8');
    const xml = decodeURIComponent(inflated);
    if (!xml.trim().startsWith('<')) {
      throw new Error('sin XML');
    }
    return xml;
  } catch {
    throw new DiagramFileError('No se pudo leer la pagina comprimida del diagrama.');
  }
}

function imageStyleUri(dataUri: string): string {
  // draw.io guarda las imagenes en el estilo sin ";base64": al pintar vuelve
  // a anadir el prefijo. Con el punto y coma, el parser de estilos cortaria
  // el data URI por la mitad.
  return dataUri.replace(/^(data:[^;,]+);base64,/i, '$1,');
}

/**
 * Inserta una imagen como celda nueva en la pagina actual del diagrama.
 * Devuelve el XML completo, listo para la accion `merge` de draw.io: asi el
 * resto del diagrama y el historial se conservan.
 */
export function insertDiagramImage(
  xml: string,
  image: DiagramImageInput,
  options: DiagramImageOptions = {},
): InsertedDiagramImage {
  if (!xml.trim()) {
    throw new DiagramFileError('El diagrama esta vacio.');
  }
  if (!/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/i.test(image.dataUri)) {
    throw new DiagramFileError('La imagen no tiene un data URI PNG valido.');
  }
  if (!Number.isFinite(image.width) || !Number.isFinite(image.height) || image.width <= 0 || image.height <= 0) {
    throw new DiagramFileError('La imagen no tiene un tamano valido.');
  }

  const page = /<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/.exec(xml);
  let model: string;
  let prefix: string;
  let suffix: string;

  if (page) {
    model = decodePage(page[2]);
    const openEnd = xml.indexOf('>', page.index) + 1;
    const closeStart = page.index + page[0].length - '</diagram>'.length;
    prefix = xml.slice(0, openEnd);
    suffix = xml.slice(closeStart);
  } else {
    const direct = /<mxGraphModel\b[\s\S]*?<\/mxGraphModel>/.exec(xml);
    if (!direct) {
      throw new DiagramFileError('El diagrama no contiene una pagina de draw.io.');
    }
    model = direct[0];
    prefix = xml.slice(0, direct.index);
    suffix = xml.slice(direct.index + direct[0].length);
  }

  const modelTag = /<mxGraphModel\b[^>]*>/.exec(model);
  if (!modelTag) {
    throw new DiagramFileError('La pagina del diagrama no contiene un mxGraphModel.');
  }

  const rootClose = model.lastIndexOf('</root>');
  if (rootClose < 0) {
    throw new DiagramFileError('La pagina del diagrama no contiene un <root>.');
  }

  const maxWidth = options.maxWidth ?? DEFAULT_MAX_WIDTH;
  const maxHeight = options.maxHeight ?? DEFAULT_MAX_HEIGHT;
  const ratio = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  const width = Math.max(1, Math.round(image.width * ratio));
  const height = Math.max(1, Math.round(image.height * ratio));

  const pageWidth = numberAttribute(modelTag[0], 'pageWidth', DEFAULT_PAGE_WIDTH);
  const pageHeight = numberAttribute(modelTag[0], 'pageHeight', DEFAULT_PAGE_HEIGHT);

  // El centro de la pagina es una posicion estable: no depende de donde tenga
  // el zoom o el desplazamiento el iframe, y queda dentro del area que draw.io
  // exporta e imprime. dx/dy no sirven para esto porque no son el origen de la
  // vista: draw.io los ignora al cargar y los reescribe al guardar.
  const x = Math.round((pageWidth - width) / 2);
  const y = Math.round((pageHeight - height) / 2);

  const baseId = (options.id ?? `paste-${Date.now().toString(36)}`).replace(/[^A-Za-z0-9_-]/g, '-');
  let cellId = baseId || 'paste';
  let attempt = 2;
  while (xml.includes(`id="${cellId}"`)) {
    cellId = `${baseId || 'paste'}-${attempt}`;
    attempt += 1;
  }

  const style = [
    'shape=image',
    'imageAspect=0',
    'aspect=fixed',
    'verticalLabelPosition=bottom',
    'verticalAlign=top',
    `image=${imageStyleUri(image.dataUri)}`,
  ].join(';');

  const cell =
    `        <mxCell id="${cellId}" value="" style="${escapeXmlAttribute(style)};" vertex="1" parent="1">\n` +
    `          <mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry" />\n` +
    `        </mxCell>\n      `;

  const mergedModel = model.slice(0, rootClose) + cell + model.slice(rootClose);
  return {
    xml: prefix + mergedModel + suffix,
    cellId,
    width,
    height,
    x,
    y,
  };
}
