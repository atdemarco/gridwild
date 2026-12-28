package com.gridwild.app;

import java.util.Set;

public class AlertRulesCheck {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    public static void main(String[] args) {
        check(!AlertRules.validWindow(-1,50) && !AlertRules.validWindow(0,1440));
        check(!AlertRules.validWindow(5,5));
        for (int minute=0;minute<1440;minute++) {
            boolean overnight = minute>=1320 || minute<420;
            boolean daytime = minute>=510 && minute<675;
            check(AlertRules.delivery("alert",1320,420,minute).equals(overnight?"silent":"alert"));
            check(AlertRules.delivery("alert",510,675,minute).equals(daytime?"silent":"alert"));
            check(AlertRules.delivery("silent",1320,420,minute).equals("silent"));
            check(AlertRules.delivery("off",1320,420,minute).equals("off"));
        }
        System.out.println("All 1440 minutes passed for daytime and overnight quiet hours, silent and off");
        long end=2000000000L;
        check(AlertRules.partyStage(end-300001,end,false).equals("waiting"));
        check(AlertRules.partyStage(end-300000,end,false).equals("soon"));
        check(AlertRules.partyStage(end-1000,end,true).equals("waiting"));
        check(AlertRules.partyStage(end,end,false).equals("ended"));
        check(AlertRules.partyStage(end+3600001,end,false).equals("expired"));
        // DC test square verified against the packaged Leaflet HUD.
        double lat=38.9263, lng=-77.03704;
        check(AlertRules.contains(lat,lng,-1406779,772821,0,null,null));
        check(!AlertRules.contains(lat,lng,-1406778,772821,0,null,null));
        check(AlertRules.contains(lat,lng,-1406775,772825,4,null,null));
        check(!AlertRules.contains(lat,lng,-1406774,772825,4,null,null));
        check(AlertRules.contains(lat,lng,0,0,0,Set.of("-1406779,772821"),null));
        check(!AlertRules.contains(lat,lng,0,0,0,Set.of("0,0"),null));
        double[][][] rings={{{0,0},{1,0},{1,1},{0,1}},{{38,-78},{39,-78},{39,-77},{38,-77}}};
        check(AlertRules.contains(lat,lng,0,0,0,null,rings));
        check(!AlertRules.contains(39.1,lng,0,0,0,null,rings));
        check(!AlertRules.contains(Double.NaN,lng,0,0,0,null,null));
        System.out.println("Party deadlines, late alarms, grid, radius, target sets and polygons passed");
    }
}
