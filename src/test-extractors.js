import { searchYouTube, getYouTubeInfo } from './services/youtube.js';
import { getTikTokInfo } from './services/tiktok.js';
import { getInstagramInfo } from './services/instagram.js';

async function runTests() {
  console.log('1. Testing YouTube Search...');
  const results = await searchYouTube('Rick Astley Never Gonna Give You Up', 3);
  console.log(`   Found ${results.length} results. Top: "${results[0]?.title}" (${results[0]?.timestamp})`);

  console.log('2. Testing YouTube Info & Formats...');
  const ytInfo = await getYouTubeInfo(results[0].url);
  console.log(`   Title: "${ytInfo.title}", Formats: ${ytInfo.formats.map((f) => f.label).join(', ')}`);

  console.log('3. Testing TikTok Info...');
  try {
    const ttInfo = await getTikTokInfo('https://www.tiktok.com/@tiktok/video/7106594312292453675');
    console.log(`   Title: "${ttInfo.title.slice(0, 40)}", Formats: ${ttInfo.formats.map((f) => f.label).join(', ')}`);
  } catch (e) {
    console.log(`   TikTok test note: ${e.message}`);
  }

  console.log('4. Testing Instagram Info...');
  try {
    const igInfo = await getInstagramInfo('https://www.instagram.com/reel/C5vL1J2N9kI/');
    console.log(`   Title: "${igInfo.title.slice(0, 40)}", Formats: ${igInfo.formats.length}`);
  } catch (e) {
    console.log(`   Instagram test note: ${e.message}`);
  }

  console.log('Extractor tests completed.');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
