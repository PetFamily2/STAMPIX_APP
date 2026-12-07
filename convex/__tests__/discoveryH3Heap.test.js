import { describe, expect, test } from 'bun:test';
import { gridDisk, latLngToCell } from 'h3-js';
import {
  gridDisk as browserDisk,
  latLngToCell as browserCell,
} from 'h3-js/dist/browser/h3-js.es.js';

const known = [
  [32.0853, 34.7818, '852db0cffffffff'],
  [31.7683, 35.2137, '852db2b3fffffff'],
  [37.775, -122.4183333, '85283083fffffff'],
  [0, 0, '85754e67fffffff'],
  [0, 179.999, '857eb573fffffff'],
  [0, -179.999, '857eb573fffffff'],
  [89.999, 0, '85032623fffffff'],
  [-89.999, 0, '85f29383fffffff'],
];

describe('smaller Convex browser H3 initial heap', () => {
  test.each(
    known
  )('keeps the golden cell and complete neighborhood at %p,%p', (lat, lng, expected) => {
    expect(browserCell(lat, lng, 5)).toBe(expected);
    // Nearby-business queries clamp to 50 km: ceil(50/8) + 2 = 9 rings.
    expect(browserDisk(expected, 9)).toEqual(gridDisk(expected, 9));
  });

  test('matches the unpatched standard distribution across the globe and input radii', () => {
    let state = 25;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let sample = 0; sample < 256; sample++) {
      const lat = random() * 180 - 90;
      const lng = random() * 360 - 180;
      const normal = latLngToCell(lat, lng, 5);
      const radius = [1, 4, 9, 20][sample % 4];
      expect(browserCell(lat, lng, 5)).toBe(normal);
      expect(browserDisk(normal, radius)).toEqual(gridDisk(normal, radius));
    }
  });
});
