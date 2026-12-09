import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'ModaBox LIVE – Пазаруване на живо',
  description:
    'Гледайте ModaBox LIVE на живо, задавайте въпроси в чата, изберете размер и поръчайте директно с бърза доставка чрез Еконт.',
  openGraph: {
    title: 'ModaBox LIVE – Пазаруване на живо',
    description:
      'Директни представяния на нови колекции и ексклузивни LIVE оферти от ModaBox.',
    url: 'https://modabox.eu/live',
  },
};

export default function LiveLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
