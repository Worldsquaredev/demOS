import { releaseData } from '../../src/lib/releases';
import { ChangelogHistory } from '../../src/components/whats-new';

// Rendered from the repo's CHANGELOG.md at build time: one record per
// version feeds this page, the hero's "What's new" panel and the release
// notes. Each version has its own anchor (#0.1.6) for the apps' "See
// what's new" link. Drafts are not part of a public build.
const data = releaseData();

export const metadata = {
  title: "What's new in demOS",
  description: 'Follow the development of demOS: what changed in each release and anything you need to do.',
};

export default function ChangelogPage() {
  return (
    <div className="changelog">
      <h1 style={{ marginTop: 0 }}>{data.title}</h1>
      {data.intro.map((p) => <p key={p} className="lede changelog-intro">{p}</p>)}
      <ChangelogHistory entries={data.entries} sourcePublic={data.wording.sourcePublic} />
    </div>
  );
}
