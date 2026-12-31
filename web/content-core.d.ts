// Browser global provided by content-core.js.
declare namespace ContentCore {
  type Mark = "bold" | "italic" | "underline" | "strike" | "code";
  interface Run {
    text: string;
    marks?: Mark[];
    href?: string;
  }
  interface Item {
    runs: Run[];
    children: Item[];
  }
  interface Cell {
    runs: Run[];
    colspan: number;
    rowspan: number;
  }
  interface Asset {
    id: string;
    path: string;
    mime: string;
    alt: string;
  }
  interface Warning {
    code: string;
    location: string;
    detail: string;
  }
  interface BlockData {
    paragraph: { runs: Run[] };
    heading: { level: number; runs: Run[] };
    image: { assetId: string; caption: Run[] };
    table: { rows: Cell[][] };
    list: { ordered: boolean; items: Item[] };
    "custom.quote": {
      dataVersion: 1;
      alignment: "left" | "center";
      runs: Run[];
      caption: Run[];
    };
    "custom.code": { dataVersion: 1; code: string };
    "custom.divider": { dataVersion: 1 };
    opaque: {
      sourceType: string;
      encoding: "base64";
      payload: string;
      text: string;
    };
  }
  type Block = {
    [K in keyof BlockData]: { id: string; type: K; data: BlockData[K] };
  }[keyof BlockData];
  interface Article {
    version: "1.0";
    title: string;
    blocks: Block[];
    assets: Asset[];
    meta: {
      ingest?: { parserVersion: string; warnings: Warning[] };
      source?: { filename: string; bytes: number; sha256: string };
    };
  }
  interface Value {
    document: Article;
    files: Map<string, Uint8Array>;
  }
  interface HTMLTool<T = Record<string, unknown>> {
    label?: string;
    validate(data: unknown): boolean;
    toText?(data: T): string;
  }
  type HTMLTools = Record<`custom.${string}`, HTMLTool>;
  interface ReadOptions {
    tools?: HTMLTools;
    signal?: AbortSignal;
    readAsset?: (
      src: string,
      context: { signal?: AbortSignal },
    ) => Promise<Blob>;
  }
  function parseDocx(file: File): Promise<Value>;
  function fromHTML(
    html: string,
    options?: ReadOptions,
  ): Promise<Value & { sources: Map<string, string> }>;
  function toHTML(
    doc: Article,
    options?: {
      tools?: HTMLTools;
      resolveAsset?: (asset: Asset) => string | undefined;
    },
  ): string;
}
