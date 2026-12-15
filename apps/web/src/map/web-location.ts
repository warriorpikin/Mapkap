import type { LocationError, LocationFix, LocationProvider } from '@kampusone/map-engine';

function toFix(p: GeolocationPosition): LocationFix {
  return {
    coordinate: [p.coords.longitude, p.coords.latitude],
    accuracy: p.coords.accuracy,
    heading: p.coords.heading,
    speed: p.coords.speed,
    timestamp: p.timestamp,
  };
}

function toError(e: GeolocationPositionError): LocationError {
  if (e.code === e.PERMISSION_DENIED) return { code: 'permission-denied', message: 'Location permission was denied.' };
  if (e.code === e.TIMEOUT) return { code: 'timeout', message: 'Getting your location took too long.' };
  return { code: 'unavailable', message: 'Your location is not available right now.' };
}

const OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 };

type OrientationEventWithCompass = DeviceOrientationEvent & { webkitCompassHeading?: number };
type OrientationCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Browser implementation of the engine's LocationProvider. */
export const webLocation: LocationProvider = {
  watch(onFix, onError) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onError({ code: 'unsupported', message: 'This browser cannot share your location.' });
      return () => undefined;
    }
    const id = navigator.geolocation.watchPosition((p) => onFix(toFix(p)), (e) => onError(toError(e)), OPTIONS);
    return () => navigator.geolocation.clearWatch(id);
  },

  current() {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject({ code: 'unsupported', message: 'This browser cannot share your location.' } satisfies LocationError);
        return;
      }
      navigator.geolocation.getCurrentPosition((p) => resolve(toFix(p)), (e) => reject(toError(e)), OPTIONS);
    });
  },

  /** Must be called from a user gesture on iOS (permission prompt). */
  async watchHeading(onHeading) {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return () => undefined;
    const ctor = window.DeviceOrientationEvent as unknown as OrientationCtor;
    if (typeof ctor.requestPermission === 'function') {
      try {
        if ((await ctor.requestPermission()) !== 'granted') return () => undefined;
      } catch {
        return () => undefined;
      }
    }
    const handler = (ev: Event) => {
      const e = ev as OrientationEventWithCompass;
      let h: number | null = null;
      if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
      else if (e.absolute && typeof e.alpha === 'number') h = (360 - e.alpha) % 360;
      if (h !== null) {
        const angle = (screen.orientation?.angle ?? 0) as number;
        onHeading((h + angle + 360) % 360);
      }
    };
    const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(evt, handler, true);
    return () => window.removeEventListener(evt, handler, true);
  },
};
