// What you see through the doors, painted pixel by pixel.
import { ICON, ink, rng } from './kit.js';
import { AMB, CY, MAG, VIO } from './props.js';

const fade = (c, y0, y1, ...stops) => {
  const g = c.createLinearGradient(0, y0, 0, y1);
  stops.forEach((col, i) => g.addColorStop(i / (stops.length - 1), col));
  return g;
};

export const VIEW = {
  /** Down the alley, towards Neon & Nori. 44 by 60. */
  alley(c, w, h) {
    c.fillStyle = '#0c0820';
    c.fillRect(0, 0, w, h);
    const pr = rng(3);
    for (let i = 0; i < 6; i++) {
      const k = i / 6;
      const x = Math.round(k * 17);
      const top = Math.round(k * 20);
      c.fillStyle = ['#241450', '#2c1a5e', '#38206e', '#48287e', '#5e308c', '#7a3a96'][i];
      c.fillRect(x, top, 4, h - top - Math.round((1 - k) * 2));
      c.fillRect(w - x - 4, top, 4, h - top);
      c.fillStyle = [MAG, CY, AMB, VIO, MAG, AMB][i];
      if (i < 5) {
        c.fillRect(i % 2 ? w - x - 3 : x + 1, top + 12 + ((pr() * 8) | 0), 2, 7);
      }
    }
    const g = c.createLinearGradient(0, 22, 0, h);
    g.addColorStop(0, '#ff9a5a');
    g.addColorStop(0.5, '#d04a7a');
    g.addColorStop(1, '#40206a');
    c.fillStyle = g;
    c.fillRect(18, 22, 8, h - 24);
    c.fillStyle = '#2a1440';
    for (let y = 0; y < 18; y++) c.fillRect(18 - y, h - 18 + y, 8 + y * 2, 1);
    c.fillStyle = '#ffb45e';
    c.fillRect(20, h - 22, 4, 3);
    c.fillStyle = '#ff5a88';
    for (let i = 0; i < 5; i++) c.fillRect(8 + i * 7, 12 + (i % 2) * 3, 2, 3);
    c.fillStyle = '#8a5a9a';
    for (let i = 0; i < 6; i++) c.fillRect(20 - i * 2, h - 15 + i * 3, 4 + i * 4, 1);
  },
  /** Out of the alley, over the crossing, to the café with the big teacup on its roof. 36 by 58. */
  street(c, w, h) {
    c.fillStyle = fade(c, 0, 34, '#160c38', '#5a1f7a', '#d0407a');
    c.fillRect(0, 0, w, h);
    const r = rng(12);
    for (const [x, y, bw] of [
      [4, 14, 6],
      [27, 10, 6],
      [23, 17, 5],
    ]) {
      c.fillStyle = '#2a1656';
      c.fillRect(x, y, bw, 24);
      for (let i = 0; i < 9; i++) {
        c.fillStyle = [CY, MAG, '#ffd27a'][(r() * 3) | 0];
        c.fillRect(x + 1 + ((r() * (bw - 2)) | 0), y + 2 + ((r() * 18) | 0), 1, 1);
      }
    }
    c.fillStyle = '#6a5290';
    c.fillRect(9, 17, 18, 21);
    c.fillStyle = '#2b2150';
    c.fillRect(8, 16, 20, 2);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = ['#ffd27a', CY, '#ffd27a', '#ff8ab0', '#ffd27a', '#2b2150'][i];
      c.fillRect(11 + (i % 3) * 5, 19 + (i > 2 ? 4 : 0), 3, 2);
    }
    c.fillStyle = '#fbf6ea';
    c.fillRect(14, 9, 8, 5);
    c.fillRect(15, 14, 6, 1);
    c.fillRect(12, 15, 12, 1);
    c.fillRect(22, 10, 2, 1);
    c.fillRect(23, 10, 1, 3);
    c.fillRect(22, 12, 1, 1);
    c.fillStyle = '#22d0b8';
    c.fillRect(14, 11, 8, 1);
    c.fillStyle = '#e8d8ff';
    for (const [x, y] of [
      [16, 7],
      [17, 5],
      [16, 3],
      [19, 7],
      [20, 5],
      [19, 3],
    ])
      c.fillRect(x, y, 1, 2);
    c.fillStyle = '#0c1a1e';
    c.fillRect(9, 27, 18, 3);
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 3 === 1 ? '#5ef0c8' : '#ffb45e';
      c.fillRect(10 + i * 2, 28, 1, 1);
    }
    c.fillStyle = fade(c, 30, 38, '#ffd98a', '#ff9a3c');
    c.fillRect(9, 30, 18, 8);
    c.fillStyle = '#7a3a1c';
    c.fillRect(9, 35, 18, 3);
    c.fillRect(11, 32, 14, 1);
    c.fillStyle = '#1a0f2c';
    for (const x of [13, 21]) {
      c.fillRect(x, 33, 2, 2);
      c.fillRect(x - 1, 35, 4, 3);
    }
    c.fillStyle = '#8d87ad';
    c.fillRect(0, 38, w, 1);
    c.fillStyle = fade(c, 39, h, '#4a2f66', '#241c46');
    c.fillRect(0, 39, w, h - 39);
    c.fillStyle = '#a99ccf';
    [
      [40, 1, 5],
      [42, 1, 6],
      [45, 2, 8],
      [49, 2, 10],
      [53, 3, 13],
    ].forEach(([y, t, half]) => c.fillRect(w / 2 - half, y, half * 2, t));
    c.fillStyle = '#ff2a4a';
    c.fillRect(5, 40, 3, 1);
    c.fillStyle = '#eaf6ff';
    c.fillRect(28, 41, 3, 1);
    c.fillStyle = 'rgba(255,170,90,.9)';
    for (const [x, y] of [
      [13, 41],
      [21, 44],
      [16, 47],
      [20, 51],
      [12, 51],
    ])
      c.fillRect(x, y, 2, 1);
    for (let i = 0; i < 7; i++) {
      c.fillStyle = ['#0e0820', '#150c2c', '#1c1038', '#231444', '#2c1850', '#341c5a', '#3c2064'][i];
      const top = (i * 1.6) | 0;
      const low = (h - i * 2.4) | 0;
      c.fillRect(i, top, 1, low - top);
      c.fillRect(w - 1 - i, top, 1, low - top);
    } // the walls you are standing between
    c.fillStyle = MAG;
    c.fillRect(3, 18, 2, 5);
    c.fillStyle = VIO;
    c.fillRect(w - 5, 22, 2, 6);
    c.fillStyle = '#ff5a4a';
    c.fillRect(2, 30, 2, 3);
  },
  /** Into the café: shelves of tea, the urn and a cup on the counter. 34 by 56. */
  cafe(c, w, h) {
    c.fillStyle = fade(c, 0, 44, '#6a3018', '#d8782e', '#ffb45e');
    c.fillRect(0, 0, w, h);
    const r = rng(6);
    for (const y of [21, 29]) {
      c.fillStyle = '#5a2a16';
      c.fillRect(0, y, w, 1);
      c.fillStyle = '#ffe2ae';
      c.fillRect(0, y + 1, w, 1);
      for (let x = 1; x < w - 2; x += 3) {
        c.fillStyle = ['#1f8f6a', '#c0445a', '#f3efe6', '#3a6fb0', '#e0c25a'][(r() * 5) | 0];
        const t = 3 + ((r() * 3) | 0);
        c.fillRect(x, y - t, 2, t);
      }
    }
    c.fillStyle = '#e6b04a';
    c.fillRect(5, 31, 6, 6);
    c.fillRect(6, 29, 4, 2);
    c.fillStyle = '#7a4a1a';
    c.fillRect(10, 34, 2, 1);
    c.fillRect(5, 33, 6, 1);
    c.fillStyle = '#fbf6ea';
    c.fillRect(20, 33, 6, 3);
    c.fillRect(21, 36, 4, 1);
    c.fillRect(26, 34, 2, 1);
    c.fillStyle = '#fff2d8';
    for (const [x, y] of [
      [21, 30],
      [22, 28],
      [24, 30],
      [25, 28],
    ])
      c.fillRect(x, y, 1, 2);
    c.fillStyle = '#ffd98a';
    c.fillRect(0, 37, w, 1);
    c.fillStyle = '#8a4b2c';
    c.fillRect(0, 38, w, 9);
    c.fillStyle = '#5a2a16';
    for (let x = 4; x < w; x += 7) c.fillRect(x, 38, 1, 9);
    c.fillStyle = fade(c, 47, h, '#c9803f', '#8a4b2c');
    c.fillRect(0, 47, w, h - 47);
    c.fillStyle = '#6b3520';
    for (const [y, t] of [
      [49, 1],
      [52, 1],
    ])
      c.fillRect(0, y, w, t);
    c.fillStyle = '#c0203f';
    c.fillRect(13, 41, 7, 2);
    c.fillStyle = '#2a1626';
    c.fillRect(16, 43, 1, 7);
    c.fillRect(14, 50, 5, 1);
  },
  /** Down the stairs to the bar. 32 by 50. */
  stairs(c, w, h) {
    c.fillStyle = '#12081f';
    c.fillRect(0, 0, w, h);
    const n = 9;
    for (let i = 0; i < n; i++) {
      const top = Math.round(i * 1.5);
      const low = h - Math.round(i * 2.5);
      c.fillStyle = ['#1b0f34', '#221240', '#2c154a', '#381854', '#461b5c', '#561e62', '#6a2168', '#80256c', '#9a2a70'][
        i
      ];
      c.fillRect(i, top, w - i * 2, low - top);
      c.fillStyle = i % 2 ? '#c9b4e6' : '#8f7bc0';
      c.fillRect(i, low - 1, w - i * 2, 1);
      c.fillStyle = '#2a1440';
      c.fillRect(i, low - 2, w - i * 2, 1);
    }
    c.fillStyle = '#ff4a7d';
    c.fillRect(9, 12, 14, 17);
    c.fillStyle = '#1c0826';
    c.fillRect(10, 13, 12, 16);
    ink.bits(c, ICON.cocktail, 11, 16, 1, CY);
    c.fillStyle = '#ff4a7d';
    c.fillRect(14, 18, 4, 1);
    c.fillStyle = '#ffe11a';
    c.fillRect(20, 14, 1, 2);
    c.fillStyle = AMB;
    c.fillRect(20, 25, 1, 2);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = CY;
      c.fillRect(i, 33 - i, 1, 2);
      c.fillStyle = MAG;
      c.fillRect(w - 1 - i, 33 - i, 1, 2);
    } // the handrails
  },
};
