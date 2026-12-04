import type { Metadata, Viewport } from 'next';
import { Bungee, IBM_Plex_Mono, Pacifico, Press_Start_2P, Space_Grotesk } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

const pressStart = Press_Start_2P({ weight: '400', subsets: ['latin'], variable: '--font-press-start' });
const spaceGrotesk = Space_Grotesk({ subsets: ['latin'], variable: '--font-space-grotesk' });
// Marquee lettering: red script word over chunky gold block letters.
const pacifico = Pacifico({ weight: '400', subsets: ['latin'], variable: '--font-script' });
const bungee = Bungee({ weight: '400', subsets: ['latin'], variable: '--font-bungee' });
const plexMono = IBM_Plex_Mono({ weight: ['500', '600', '700'], subsets: ['latin'], variable: '--font-plex-mono' });

export const metadata: Metadata = {
  title: 'Fruit Machine — Classic Arcade Edition',
  description: 'A three-reel arcade fruit machine played with virtual credits.',
};

export const viewport: Viewport = {
  themeColor: '#2c180a',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${pressStart.variable} ${spaceGrotesk.variable} ${plexMono.variable} ${pacifico.variable} ${bungee.variable}`}>
      <body className="min-h-screen bg-surface font-body text-on-surface antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
