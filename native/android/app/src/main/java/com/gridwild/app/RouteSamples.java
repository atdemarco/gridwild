package com.gridwild.app;

// Mirror gw-party.js's paused-route filter without waking the WebView.
// Fog still receives every fix accepted by WalkService.
final class RouteSamples {
    private static final double CELL = 20 * 0.3048;
    private static final double RADIUS = 6378137;
    private Point last, pending;

    private static final class Point {
        final double x, y, latitude, longitude, accuracy;
        final long time;
        Point(double lat, double lng, double accuracy, long time) {
            latitude = Math.toRadians(lat);
            longitude = Math.toRadians(lng);
            this.accuracy = accuracy;
            this.time = time;
            x = Math.floor(RADIUS * longitude / CELL);
            double s = Math.sin(Math.toRadians(Math.max(-85.05112878, Math.min(85.05112878, lat))));
            y = Math.floor(RADIUS * Math.log((1+s)/(1-s)) / (2*CELL));
        }
        double distance(Point other) {
            double a = Math.sin((latitude-other.latitude)/2);
            double b = Math.sin((longitude-other.longitude)/2);
            return 12742000 * Math.asin(Math.sqrt(Math.min(1,
                a*a + Math.cos(latitude)*Math.cos(other.latitude)*b*b)));
        }
    }

    boolean accept(double lat, double lng, double accuracy, long time) {
        if (!(Math.abs(lat)<=90 && Math.abs(lng)<=180 && accuracy>0 && accuracy<=60)) return false;
        Point p = new Point(lat,lng,accuracy,time);
        if (last != null) {
            long dt = time - last.time;
            if (dt <= 0 || (dt < 8000 && p.x == last.x && p.y == last.y)) return false;
            boolean confirmed = pending != null && time - pending.time <= 90000 &&
                pending.distance(p) <= Math.max(30, pending.accuracy+accuracy+10);
            double meters = last.distance(p);
            double speed = meters / Math.max(1, dt/1000.0);
            if (!confirmed && dt <= 90000 && meters >= 24 &&
                meters > 0.75 * Math.max(18,accuracy+last.accuracy+8) &&
                (speed >= 4.5 || (accuracy >= 25 && speed >= 2.4) ||
                    (last.accuracy <= 25 && accuracy >= last.accuracy*1.8 && meters >= 35))) {
                pending = p;
                return false;
            }
        }
        last = p;
        pending = null;
        return true;
    }
}
