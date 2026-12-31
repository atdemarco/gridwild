package com.gridwild.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class RegionPluginTest {
    @Test public void boundedRangesAndPublicIndexesOnly() throws Exception {
        String base="https://assets.gridwild.com/";
        String archive=base+"osm/protomaps/shards/usa.pmtiles";
        assertEquals(archive,RegionPlugin.source(archive,4294967296L,16384).toString());
        RegionPlugin.source(base+"previews/release/shards_manifest.sizes-v1.json",0,0);
        RegionPlugin.source(base+"previews/release/regions/-86_47/metadata/shards/meta_-5497_3018.json.gz",0,0);
        RegionPlugin.source(base+"terrain/us-m1-g2-v1/groups/13/1120/1522.bin",0,0);
        for(String invalid:new String[]{archive,base+"private/notes.json",base+"osm/protomaps/../file.json",
            base+"previews/other.json.gz",base+"previews/manifest.json?token=secret","https://external.test/previews/map.json"}){
            try{RegionPlugin.source(invalid,0,0);fail(invalid);}catch(IllegalArgumentException expected){}
        }
        for(int size:new int[]{-1,4194305}){
            try{RegionPlugin.source(archive,0,size);fail();}catch(IllegalArgumentException expected){}
        }
    }
}
