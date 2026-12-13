import type { Metadata } from 'next';
import { fusionPolicy } from '@/server/fusionPolicy';
import HomeScreen from '@/components/HomeScreen';
import { homeTags, metaLocale, siteOrigin } from '@/lib/linkPreview';

export async function generateMetadata(): Promise<Metadata> {
  const [locale, origin] = await Promise.all([metaLocale(), siteOrigin()]);
  return homeTags(locale, origin, true);
}

export default function Home() {
  return <HomeScreen allowFusion={fusionPolicy().enabled} />;
}
