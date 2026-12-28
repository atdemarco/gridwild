package com.gridwild.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// Each job has one durable row. Only the opaque job ID goes into WorkManager.
// Callers hold the store lock between reading a checkpoint and writing its successor.
final class UploadStore extends SQLiteOpenHelper {
    private static UploadStore instance,backups;
    static synchronized UploadStore backups(Context c) {
        if(backups==null) backups=new UploadStore(c.getApplicationContext(),true);
        return backups;
    }
    static synchronized UploadStore get(Context c) {
        if(instance==null) instance=new UploadStore(c.getApplicationContext(),false);
        return instance;
    }
    final Context context;
    final SharedPreferences prefs;
    final File folder;
    String active;
    private UploadStore(Context c,boolean backup) {
        super(c,backup?"draft_backup.db":"submitted.db",null,1);
        context=c;
        prefs=c.getSharedPreferences(backup?"draft_control":"submission_control",Context.MODE_PRIVATE);
        folder=new File(c.getNoBackupFilesDir(),backup?"draft_backups":"submissions");
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE jobs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, item TEXT NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int old,int next) {}
    JSONObject find(String id) throws Exception {
        try(Cursor rows=getReadableDatabase().rawQuery("SELECT item FROM jobs WHERE id=?",new String[]{id})){
            return rows.moveToFirst()?new JSONObject(rows.getString(0)):null;
        }
    }
    ArrayList<JSONObject> jobs() throws Exception {
        ArrayList<JSONObject> jobs=new ArrayList<>();
        try(Cursor rows=getReadableDatabase().rawQuery("SELECT item FROM jobs ORDER BY rowid",null)){
            while(rows.moveToNext()) jobs.add(new JSONObject(rows.getString(0)));
        }
        return jobs;
    }
    String owner(){return prefs.getString("owner","");}
    boolean wifi(){return prefs.getBoolean("wifi",false);}
    boolean owned(JSONObject j){return !owner().isEmpty() && owner().equals(j.optString("owner"));}
    static boolean live(JSONObject j) {
        return "queued".equals(j.optString("status")) || "uploading".equals(j.optString("status"));
    }
    void save(JSONObject j) throws Exception {
        getWritableDatabase().execSQL("INSERT OR REPLACE INTO jobs(id,owner,item) VALUES(?,?,?)",
            new Object[]{j.getString("id"),j.getString("owner"),j.toString()});
    }
    File file(String id,int index) throws IOException {
        if(!UUID.fromString(id).toString().equals(id) || index<0) throw new IOException();
        if(!folder.isDirectory() && !folder.mkdirs()) throw new IOException();
        return new File(folder,id+"-"+index+".img");
    }
    void append(JSONObject row,int index,long offset,String encoded) throws Exception {
        long size=row.getJSONArray("photos").getJSONObject(index).getLong("size");
        File f=file(row.getString("id"),index);
        byte[] bytes=Base64.decode(encoded,Base64.DEFAULT);
        if(f.length()!=offset || offset+bytes.length>size) throw new IllegalStateException();
        try(java.io.FileOutputStream stream=new java.io.FileOutputStream(f,true)){
            stream.write(bytes);
            if(f.length()==size) stream.getFD().sync();
        }
    }
    void clearFiles(JSONObject j) throws Exception {
        int count=j.getJSONArray("photos").length()+(j.has("metadataFile")?1:0);
        for(int i=0;i<count;i++) {
            File image=file(j.getString("id"),i);
            if(image.exists()) image.delete();
        }
    }
    void forget(JSONObject j) throws Exception {
        clearFiles(j);
        getWritableDatabase().delete("jobs","id=?",new String[]{j.getString("id")});
    }
    void select(String owner,boolean disconnect) throws Exception {
        if (owner.equals(owner()) && !disconnect) return;
        prefs.edit().putString("owner",owner).commit();
        for(JSONObject j:jobs()) {
            if (!owned(j) || disconnect) {
                if (live(j)) {
                    j.put("status","paused").put("error","Sign back in and check the linked account before retrying.");
                    j.remove("secret");
                    save(j);
                }
            }
        }
    }
    // Never persist iNaturalist credentials. Seal the GridWild login for just
    // this approved job. Pausing, failing or completing drops the sealed copy.
    private static synchronized SecretKey key() throws Exception {
        String alias="gridwild.outbox.v1";
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(alias)) return (SecretKey)store.getKey(alias,null);
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return gen.generateKey();
    }
    static String seal(String id,String session) throws Exception {
        if(session.isEmpty()) throw new IllegalArgumentException();
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key());
        c.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+"."+
            Base64.encodeToString(c.doFinal(session.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
    }
    static String open(JSONObject job) throws Exception {
        String secret=job.getString("secret");
        int sep=secret.indexOf('.');
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(secret.substring(0,sep),0)));
        c.updateAAD(job.getString("id").getBytes(StandardCharsets.UTF_8));
        return new String(c.doFinal(Base64.decode(secret.substring(sep+1),0)),StandardCharsets.UTF_8);
    }
}
