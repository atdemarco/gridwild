package com.gridwild.app;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.location.Location;
import com.getcapacitor.JSObject;
import org.json.JSONArray;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

// Temporary handoff to the existing Field Party outbox and fog store.
// The HUD acknowledges only after its writes succeed. No separate walk archive.
final class WalkStore extends SQLiteOpenHelper {
    static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static WalkStore instance;
    static synchronized WalkStore get(Context context) {
        if (instance == null) instance = new WalkStore(context.getApplicationContext());
        return instance;
    }

    private WalkStore(Context context) { super(context, "pending-gps.db", null, 1); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE fixes(seq INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT, kind TEXT, " +
            "source TEXT, lat REAL, lng REAL, accuracy REAL, stamp INTEGER)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {}

    void visit(String player, String kind, String source, Location fix, long time) {
        getWritableDatabase().execSQL("INSERT INTO fixes(player,kind,source,lat,lng,accuracy,stamp) VALUES(?,?,?,?,?,?,?)",
            new Object[]{player,kind,source,fix.getLatitude(),fix.getLongitude(),fix.getAccuracy(),time});
    }

    void confirm(String player, long through) {
        getWritableDatabase().delete("fixes","player=? AND seq<=?",new String[]{player,Long.toString(through)});
    }

    JSObject snapshot(String player) {
        SQLiteDatabase db = getWritableDatabase();
        db.delete("fixes","stamp<?",new String[]{Long.toString(System.currentTimeMillis()-7*86400000L)});
        JSONArray fixes = new JSONArray();
        long through = 0;
        try (Cursor c = db.rawQuery("SELECT seq,kind,source,lat,lng,accuracy,stamp FROM fixes " +
                "WHERE player=? ORDER BY seq LIMIT 200",new String[]{player})) {
            while (c.moveToNext()) {
                through = c.getLong(0);
                fixes.put(new JSObject().put("kind",c.getString(1)).put("source",c.getString(2))
                    .put("lat",c.getDouble(3)).put("lng",c.getDouble(4)).put("accuracy",c.getDouble(5))
                    .put("time",c.getLong(6)));
            }
        }
        return new JSObject().put("fixes",fixes).put("through",through);
    }
}
