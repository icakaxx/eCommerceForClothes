import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ModaBox – Луксозна мода & LIVE Shopping',
    short_name: 'ModaBox',
    description:
      'Гледайте ModaBox LIVE на живо, пазарувайте нови колекции и поръчвайте директно с Еконт.',
    start_url: '/live',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#171717',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/favicon.ico',
        sizes: '48x48',
        type: 'image/x-icon',
      },
      {
        src: '/apple-touch-icon.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  };
}
