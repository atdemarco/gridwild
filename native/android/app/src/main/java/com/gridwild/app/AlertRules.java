package com.gridwild.app;

import java.util.Set;

// Mirrors gw-quest-layer.activeTargetStatus while the WebView is sleeping.
final class AlertRules {
    static final long FIVE_MINUTES = 300000L;
    static final long MAX_LATENESS = 3600000L;

    static boolean validWindow(int start,int end) {
        return start>=0 && end>=0 && start<1440 && end<1440 && start!=end;
    }

    static String delivery(String mode,int start,int end,int minute) {
        if (!"alert".equals(mode) || !validWindow(start,end)) return mode;
        boolean quiet = start<end ? minute>=start && minute<end : minute>=start || minute<end;
        return quiet ? "silent" : mode;
    }

    static String partyStage(long now, long end, boolean warned) {
        if (end <= 0 || now - end > MAX_LATENESS) return "expired";
        if (now >= end) return "ended";
        if (!warned && end - now <= FIVE_MINUTES) return "soon";
        return "waiting";
    }

    static boolean contains(double lat, double lng, int x, int y, double radius,
                            Set<String> cells, double[][][] rings) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return false;
        if (rings != null) {
            for (double[][] ring : rings) {
                boolean in = false;
                for (int i=0, j=ring.length-1; i<ring.length; j=i++) {
                    double[] a = ring[i], b = ring[j];
                    if ((a[0] > lat) != (b[0] > lat) &&
                        lng < (b[1]-a[1])*(lat-a[0])/(b[0]-a[0])+a[1]) in = !in;
                }
                if (in) return true;
            }
            return false;
        }
        double sine = Math.sin(Math.toRadians(Math.max(-85.05112878, Math.min(85.05112878, lat))));
        double size = 20 * 0.3048;
        int ix = (int)Math.floor(6378137 * Math.toRadians(lng) / size);
        int iy = (int)Math.floor(6378137 * Math.log((1+sine)/(1-sine)) / 2 / size);
        if (cells != null) return cells.contains(ix + "," + iy);
        return Math.abs((double)ix-x) <= radius && Math.abs((double)iy-y) <= radius;
    }
}
