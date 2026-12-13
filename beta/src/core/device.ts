/**
 * Auto, Lite or Full: a guess at what this computer can handle, like 2Dope's device profiles.
 * Lite keeps fewer drawings ready and shrinks very large imports.
 */
export type DeviceProfile = 'lite' | 'full';

export interface DeviceInfo { profile: DeviceProfile; reason: string; maxSide: number }

export function detectDevice(nav: { deviceMemory?: number; hardwareConcurrency?: number; maxTouchPoints?: number; userAgent?: string }): DeviceInfo {
  const mem = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 4;
  const ipad = /iPad|Macintosh/.test(nav.userAgent ?? '') && (nav.maxTouchPoints ?? 0) > 1;
  if (mem <= 4 || cores <= 4 || ipad) {
    const why = ipad ? 'iPad' : mem <= 4 ? `${mem} GB memory` : `${cores} processor cores`;
    return { profile: 'lite', reason: why, maxSide: 2048 };
  }
  return { profile: 'full', reason: `${mem} GB memory, ${cores} cores`, maxSide: 4096 };
}
