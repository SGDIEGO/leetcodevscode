export const DIAGRAM_FILE_NAME = 'diagram.drawio';

export class DiagramFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiagramFileError';
  }
}

/** Diagrama vacio con una pagina, listo para que draw.io lo abra. */
export function blankDiagram(): string {
  return `<mxfile host="app.diagrams.net" type="device">
  <diagram id="leetcode-page-1" name="Page-1">
    <mxGraphModel dx="800" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;
}

export function isDiagramXml(xml: string): boolean {
  const text = xml.trim();
  return text.startsWith('<') && /<(?:mxfile|mxGraphModel)(?:\s|>)/.test(text);
}

export function validateDiagram(xml: string): void {
  if (!isDiagramXml(xml)) {
    throw new DiagramFileError(
      'diagram.drawio no es un XML de draw.io valido. Corrigelo o borralo para empezar de cero.',
    );
  }
}

/** Convierte el data URI que devuelve draw.io en bytes. */
export function dataUriToBuffer(data: string): Buffer {
  const match = /^data:([^,]*),(.*)$/s.exec(data);
  if (!match) {
    throw new DiagramFileError('La exportacion de draw.io no tiene un formato de datos valido.');
  }

  const [, meta, payload] = match;
  return /;base64/i.test(meta)
    ? Buffer.from(payload, 'base64')
    : Buffer.from(decodeURIComponent(payload), 'utf8');
}

export function exportFileName(format: string): string | undefined {
  switch (format.toLowerCase()) {
    case 'png':
    case 'xmlpng':
      return 'diagram.png';
    case 'svg':
    case 'xmlsvg':
      return 'diagram.svg';
    case 'xml':
      return DIAGRAM_FILE_NAME;
    default:
      return undefined;
  }
}
