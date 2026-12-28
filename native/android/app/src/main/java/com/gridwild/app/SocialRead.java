package com.gridwild.app;

import org.json.JSONArray;
import org.json.JSONObject;

// Android keeps one notification per type. Never cancel a newer replacement
// based on an older fetch, or clear another conversation's notification.
final class SocialRead {
    static boolean matches(String type, String dest, long posted, JSONObject read) {
        if (dest.isEmpty() || posted > read.optLong("since",-1)) return false;
        String kind = read.optString("kind");
        switch (type) {
            case "direct": case "party_chat":
                return type.equals(kind) && dest.equals(read.optString("id"));
            case "inbox": // local test notification
                return kind.equals("opened") && dest.equals("inbox");
            case "friend_request": case "chat_request": case "party_invite":
            case "party_join_request": case "vista_share":
                if (kind.equals("handled")) return dest.equals(read.optString("id"));
                JSONArray pending = read.optJSONArray("pending");
                // A full page may have older, still-pending requests beyond it.
                if (!kind.equals("inbox") || pending == null || pending.length() >= 30) return false;
                for (int i=0;i<pending.length();i++) if (dest.equals(pending.optString(i))) return false;
                return true;
            default: return false;
        }
    }
}
