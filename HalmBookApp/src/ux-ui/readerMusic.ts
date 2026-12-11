export type MusicTrack = {
  id: string;
  title: string;
  artist: string;
  group: 'Lofi' | 'Healing' | 'Tiếng mưa' | 'Ballad';
  duration?: string;
  asset: number;
};

// Album CC0: https://freemusicarchive.org/music/holiznacc0/public-domain-lofi
function holizna(id: string, title: string, group: 'Lofi' | 'Healing', asset: number, duration?: string): MusicTrack {
  return { id, title, group, duration, artist: 'HoliznaCC0', asset };
}

export const readerTracks: MusicTrack[] = [
  holizna('when-time-called-me-darling-lofi-relaxing-chill', 'When Time Called Me Darling', 'Lofi', require('../../assets/reader-music/when-time-called-me-darling-lofi-relaxing-chill.mp3'), '3:35'),
  holizna('bubbles-lofi-bright-relaxed', 'Bubbles', 'Lofi', require('../../assets/reader-music/bubbles-lofi-bright-relaxed.mp3'), '2:27'),
  holizna('one-night-in-france-lofi-nostalgic-chill', 'One Night in France', 'Lofi', require('../../assets/reader-music/one-night-in-france-lofi-nostalgic-chill.mp3'), '3:14'),
  holizna('still-life-lofi-chill-nostalgic', 'Still Life', 'Lofi', require('../../assets/reader-music/still-life-lofi-chill-nostalgic.mp3'), '2:14'),
  holizna('birds-lofi-chill', 'Birds', 'Lofi', require('../../assets/reader-music/birds-lofi-chill.mp3'), '2:49'),
  holizna('calm-currents-lofi-relax-calm', 'Calm Currents', 'Healing', require('../../assets/reader-music/calm-currents-lofi-relax-calm.mp3'), '2:27'),
  holizna('tranquil-mindscape-lofi-happy-reflection', 'Tranquil Mindscape', 'Healing', require('../../assets/reader-music/tranquil-mindscape-lofi-happy-reflection.mp3'), '2:33'),
  holizna('tokyo-sunset-lofi-peaceful-soft', 'Tokyo Sunset', 'Healing', require('../../assets/reader-music/tokyo-sunset-lofi-peaceful-soft.mp3')),
  holizna('peaceful-drift-lofi-nostalgic-calm', 'Peaceful Drift', 'Healing', require('../../assets/reader-music/peaceful-drift-lofi-nostalgic-calm.mp3')),
  holizna('theta-frequency-lofi-chill-calm', 'Theta Frequency', 'Healing', require('../../assets/reader-music/theta-frequency-lofi-chill-calm.mp3')),
  // Bản ghi CC0: https://rainsoundsforsleeping.com/licensing/
  { id: 'rain-soft', title: 'Mưa nhẹ', group: 'Tiếng mưa', artist: 'barkenov', duration: '1:01',
    asset: require('../../assets/reader-music/rain-soft.mp3') },
  { id: 'rain-window', title: 'Mưa bên cửa sổ', group: 'Tiếng mưa', artist: 'bastipictures', duration: '1:05',
    asset: require('../../assets/reader-music/rain-window.mp3') },
];
