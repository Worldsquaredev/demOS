import { readFileSync } from 'fs';
import { resolve } from 'path';
import ts from 'typescript';

const implementation = (file: string) => ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
  .printFile(ts.createSourceFile('source.ts', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));

it.each(['community-delivery.ts', 'tags.ts', 'rich-text.ts', 'records/validators.ts', 'records/rules.ts', 'decisions/index.ts'])('keeps the Android and desktop %s protocol logic identical', file => {
  const mobile = resolve(__dirname, '../vendor/core', file);
  const desktop = resolve(__dirname, '../../../../demos/lib/core', file);
  expect(implementation(mobile)).toBe(implementation(desktop));
});
