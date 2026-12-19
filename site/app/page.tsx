import { HomeSections } from '../src/components/home';
import { releaseData } from '../src/lib/releases';

export default function Home() {
  const data = releaseData();
  return <HomeSections latest={data.latest} wording={data.wording} />;
}
