export const SITE_TITLE = 'DevForge Notes';
export const SITE_TAGLINE = 'Unity, AI Game Dev, Play Store & Cloud Backends';
export const SITE_DESCRIPTION =
  'Practical engineering notes on Unity 3D mobile optimization, AI game dev workflows, Google Play Store compliance, and Dockerized cloud backends.';
export const SITE_DOMAIN = 'example.com';
export const SITE_URL = `https://${SITE_DOMAIN}`;

export const AUTHOR_NAME = 'Mustafa Riaz';
export const AUTHOR_ROLE = 'Unity Game Developer & Software Engineer';
export const CONTACT_EMAIL = 'hello@example.com';
export const GITHUB_URL = 'https://github.com/leekonjk/devops-blog-website';

export const CATEGORIES = {
  unity: {
    label: 'Unity',
    description: 'C# architecture, mobile performance profiling, shaders, and build pipelines.',
  },
  'ai-gamedev': {
    label: 'AI Game Dev',
    description: 'Practical AI workflows, NPC behavior, tooling automation, and asset pipelines.',
  },
  'play-store': {
    label: 'Play Store',
    description: 'Google Play Console compliance, Android SDK/API targets, AAB signing, and app-ads.txt.',
  },
  'cloud-devops': {
    label: 'Cloud & DevOps',
    description: 'Lightweight game backends, Docker, CI/CD, and static or VPS hosting.',
  },
} as const;

export type CategorySlug = keyof typeof CATEGORIES;

export const AFFILIATE_LINKS = {
  digitalocean: '/go/digitalocean',
  unityAssets: '/go/unity-assets',
} as const;
