package com.gridwild.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class GridWildPackageTest {
    @Test
    public void shipsTheLocalHud() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("com.gridwild.app", context.getPackageName());
        for (String path : new String[] { "index.html", "js/gw-here-panel.js", "js/location.js" }) {
            try (InputStream file = context.getAssets().open("public/" + path)) {
                assertTrue(path, file.available() > 10000);
            }
        }
    }
}
