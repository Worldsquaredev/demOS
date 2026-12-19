declare module 'js-yaml' {
  export function dump(obj: any): string;
  export function load(str: string): any;
}
