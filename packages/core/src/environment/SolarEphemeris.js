import { createGeospatialFrame } from './sky/geospatial.vendor.js';

// The demo uses north/up/east. Meteor3D uses east/up/south.
export const toSky = (x, y, z) => [-z, y, x];
export const toWorld = ([north, up, east]) => [east, up, -north];

export class SolarEphemeris {
    sample(utc, location, position) {
        const { longitude, latitude, altitudeM } = location;
        if (!this.geo || this.lon !== longitude || this.lat !== latitude || this.height !== altitudeM) {
            this.geo = createGeospatialFrame(longitude, latitude, altitudeM);
            this.lon = longitude;
            this.lat = latitude;
            this.height = altitudeM;
            this.observer = null;
        }
        const { x, y, z } = position;
        if (!this.observer || this.x !== x || this.y !== y || this.z !== z) {
            this.x = x; this.y = y; this.z = z;
            this.observer = this.geo.toECEF(toSky(x, y, z));
            this.eye = this.geo.sampleFrom(this.observer);
            this.utc = null;
        }
        if (this.utc !== utc) {
            const { sun, moon } = this.geo.celestial(utc, this.observer);
            const days = utc / 86400000 - 10957.5;
            this.frame = {
                ...this.eye, sun, moon, sunWorld: toWorld(sun), moonWorld: toWorld(moon),
                altitudeDeg: Math.asin(Math.max(-1, Math.min(1, sun[1]))) * 180 / Math.PI,
                north: this.geo.north, up: this.geo.up, east: this.geo.east,
                sidereal: ((280.46061837 + 360.98564736629 * days) % 360) * Math.PI / 180
            };
            this.utc = utc;
        }
        return this.frame;
    }
}
