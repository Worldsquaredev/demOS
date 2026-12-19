// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
import Link from "next/link";
import { PageHeader } from "@/components/ds/page-header";
import {
  COPYRIGHT_LINE,
  LICENSE_NAME,
  LICENSE_URL,
  SOURCE_REPOSITORY,
  WARRANTY_NOTICE,
  sourceUrl,
} from "../../lib/core/source";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { currentVersion } = require("../desktop/app-version.cjs");

export const metadata = {
  title: "License and source — demOS",
  description: "demOS is free software under the GNU AGPL. Get the exact source of this version.",
};

export const dynamic = "force-dynamic";

/**
 * Public on every node (AGPL-3.0 section 13): anyone who reaches this
 * node can see which license it runs under and where its exact source is.
 */
export default function SourcePage() {
  const version: string | null = currentVersion();
  const url = sourceUrl(version);
  return (
    <div className="mx-auto max-w-[68ch] space-y-6 py-6">
      <PageHeader title="License and source" />
      <section aria-labelledby="source-version" className="space-y-2">
        <h2 id="source-version" className="font-display text-lg font-semibold">This version</h2>
        <p>demOS {version ?? "(version unknown)"}</p>
        <p>{COPYRIGHT_LINE}</p>
      </section>
      <section aria-labelledby="source-code" className="space-y-2">
        <h2 id="source-code" className="font-display text-lg font-semibold">Source code</h2>
        <p>
          The complete source of this version is free for anyone to download:{" "}
          <a href={url} className="break-all underline">{url}</a>
        </p>
        <p className="text-sm text-muted-foreground">
          Every version is tagged in <a href={SOURCE_REPOSITORY} className="break-all underline">{SOURCE_REPOSITORY}</a>.
          If you received demOS from another device, this is where its source is.
        </p>
      </section>
      <section aria-labelledby="source-license" className="space-y-2">
        <h2 id="source-license" className="font-display text-lg font-semibold">License</h2>
        <p>{WARRANTY_NOTICE}</p>
        <p>
          License: <a href={LICENSE_URL} className="underline">{LICENSE_NAME}</a>. The full text and the
          third-party notices are in <a href="/NOTICE.txt" className="underline">NOTICE.txt</a>.
        </p>
        <p className="text-sm text-muted-foreground">
          The demOS name and logo are not covered by this license; modified versions must use their own
          name. The governing principles are in <Link href="/charter" className="underline">the Charter</Link>.
        </p>
      </section>
    </div>
  );
}
