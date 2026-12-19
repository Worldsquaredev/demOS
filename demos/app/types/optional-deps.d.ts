// Ambient declarations for optional, server-only dependencies that are not
// installed in this environment (loaded lazily / provided at runtime).
declare module 'marked' {
  export function marked(src: string, options?: any): string;
  export default marked;
}

declare module 'docx' {
  export class Paragraph {
    constructor(options?: any);
  }
  export class TextRun {
    constructor(options?: any);
  }
  export class Document {
    constructor(options?: any);
  }
  export const Packer: {
    toBuffer(doc: Document): Promise<Buffer>;
  };
  export const HeadingLevel: {
    readonly HEADING_1: any;
    readonly HEADING_2: any;
    readonly HEADING_3: any;
    readonly HEADING_4: any;
    readonly HEADING_5: any;
    readonly HEADING_6: any;
  };
}

declare module 'playwright' {
  export const chromium: any;
}

// openpgp is installed in demOS/app; real types are used.


// qrcode is installed without bundled type declarations.
declare module 'qrcode' {
  export function toDataURL(text: string, options?: any): Promise<string>;
  export function toString(text: string, options?: any): Promise<string>;
  const QRCode: {
    toDataURL: typeof toDataURL;
    toString: typeof toString;
  };
  export default QRCode;
}

// React Native storage, imported only on the React Native branch of the
// legacy hybrid local-storage adapter; never loaded by the desktop app.
declare module '@react-native-async-storage/async-storage' {
  const AsyncStorage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
    getAllKeys(): Promise<readonly string[]>;
    multiRemove(keys: readonly string[]): Promise<void>;
    clear(): Promise<void>;
  };
  export default AsyncStorage;
}
