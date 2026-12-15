import { haversine, lineLength, nearestPointOnLine } from '../geo';
import type { Position, Route, RouteStep } from '../types';

export interface LocationFix {
  coordinate: Position;
  /** Metres (68% confidence radius). */
  accuracy: number;
  /** Degrees clockwise from north, if known. */
  heading?: number | null;
  /** m/s, if known. */
  speed?: number | null;
  timestamp: number;
}

export type LocationErrorCode = 'permission-denied' | 'unavailable' | 'timeout' | 'unsupported';

export interface LocationError {
  code: LocationErrorCode;
  message: string;
}

/**
 * Implemented per platform: the web adapter wraps `navigator.geolocation`,
 * React Native would wrap `expo-location` or similar.
 */
export interface LocationProvider {
  /** Start watching; returns a function that stops watching. */
  watch(onFix: (fix: LocationFix) => void, onError: (err: LocationError) => void): () => void;
  current(): Promise<LocationFix>;
  /** Optional compass heading stream (degrees from north). */
  watchHeading?(onHeading: (deg: number) => void): Promise<() => void>;
}

export interface NavigationState {
  /** Your position snapped to the route. */
  snapped: Position;
  distanceFromRoute: number;
  distanceTravelled: number;
  distanceRemaining: number;
  durationRemaining: number;
  /** 0..1 */
  progress: number;
  nextStep: RouteStep | null;
  distanceToNextStep: number;
  offRoute: boolean;
  arrived: boolean;
}

export interface NavigationOptions {
  /** Distance from the route (m) that counts as off-route. Raised automatically for poor GPS. */
  offRouteM?: number;
  /** Consecutive off-route fixes required before reporting off-route. */
  offRouteFixes?: number;
  /** Remaining distance (m) that counts as arrived. */
  arriveM?: number;
}

/** Tracks progress along a route as location fixes arrive. Platform-neutral. */
export class NavigationSession {
  private stepAlong: number[];
  private total: number;
  private offCount = 0;
  private maxAlong = 0;

  constructor(
    public readonly route: Route,
    private opts: NavigationOptions = {},
  ) {
    this.total = lineLength(route.coordinates);
    this.stepAlong = route.steps.map((s) => nearestPointOnLine(s.coordinate, route.coordinates).along);
  }

  update(fix: LocationFix): NavigationState {
    const near = nearestPointOnLine(fix.coordinate, this.route.coordinates);
    // Never jump backwards more than 30 m (GPS jitter on parallel paths).
    const along = Math.max(near.along, this.maxAlong - 30);
    this.maxAlong = Math.max(this.maxAlong, along);
    const threshold = Math.max(this.opts.offRouteM ?? 30, fix.accuracy * 1.5);
    if (near.distance > threshold) this.offCount++;
    else this.offCount = 0;
    const offRoute = this.offCount >= (this.opts.offRouteFixes ?? 2);

    const remaining = Math.max(0, this.total - along);
    const ratio = this.total > 0 ? remaining / this.total : 0;
    const arrived = remaining <= (this.opts.arriveM ?? 15) || haversine(fix.coordinate, this.route.coordinates[this.route.coordinates.length - 1]) <= (this.opts.arriveM ?? 15);

    let nextIndex = this.stepAlong.findIndex((a, i) => i > 0 && a > along + 3);
    if (nextIndex === -1) nextIndex = this.route.steps.length - 1;
    const nextStep = this.route.steps[nextIndex] ?? null;

    return {
      snapped: near.point,
      distanceFromRoute: near.distance,
      distanceTravelled: along,
      distanceRemaining: remaining,
      durationRemaining: this.route.duration * ratio,
      progress: this.total > 0 ? Math.min(1, along / this.total) : 1,
      nextStep,
      distanceToNextStep: Math.max(0, (this.stepAlong[nextIndex] ?? this.total) - along),
      offRoute,
      arrived,
    };
  }
}
