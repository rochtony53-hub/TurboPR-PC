package mg.turbobot;

import java.security.*;
import java.security.spec.ECGenParameterSpec;
import java.util.*;

/** Genere tests/fixtures/licence-fixture.json avec le VRAI code de l'APK (LicenseCodec / LicenseLogic) : le port JavaScript doit donner EXACTEMENT les memes resultats.
 *  Compilation : javac -d out LicenseCodec.java LicenseLogic.java NetTime.java GenTokens.java   (fichiers de l'APK, non modifies) */
public class GenTokens {
    static StringBuilder sb = new StringBuilder();
    static boolean first = true;
    static final long NOW = 1797740820000L;          // 2026-12-20T02:27:00Z
    static final long TZ = 3 * 3600000L;

    static String b64(byte[] b) { return Base64.getEncoder().encodeToString(b); }
    static long day(String iso) { return java.time.LocalDate.parse(iso).toEpochDay(); }

    static void add(String name, String seed, String token, PublicKey pub) {
        byte[] tag = LicenseCodec.deviceTag(seed);
        LicenseCodec.Result r = LicenseCodec.verify(pub, token);
        StringBuilder o = new StringBuilder();
        o.append("{\"name\":\"").append(name).append("\",\"seed\":\"").append(seed).append("\",\"token\":\"").append(token).append("\",\"verify\":").append(r.code);
        if (r.token != null) {
            LicenseCodec.Token t = r.token;
            o.append(",\"legacy\":").append(t.legacy).append(",\"absolute\":").append(t.absolute).append(",\"untilEpochDay\":").append(t.untilEpochDay)
                    .append(",\"untilUnits\":").append(t.untilUnits).append(",\"days\":").append(t.days).append(",\"device\":\"").append(LicenseCodec.hex(t.device)).append("\"")
                    .append(",\"bound\":").append(t.isDeviceBound()).append(",\"id\":\"").append(LicenseCodec.hex(t.id)).append("\"");
            int pre = LicenseLogic.precheck(t, tag);
            LicenseLogic.State s = new LicenseLogic.State();
            int act = LicenseLogic.activate(s, t, tag, NOW, TZ);
            o.append(",\"precheck\":").append(pre).append(",\"activate\":").append(act).append(",\"exp\":").append(s.exp);
        }
        o.append("}");
        if (!first) sb.append(",\n"); first = false;
        sb.append(o);
    }

    public static void main(String[] a) throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC"); g.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair kp = g.generateKeyPair(), other = g.generateKeyPair();
        byte[] id = {1, 2, 3, 4, 5, 6, 7, 8};
        byte[] mine = LicenseCodec.deviceTag("pc-seed-1"), notMine = LicenseCodec.deviceTag("pc-seed-2"), none = new byte[4];
        sb.append("{\"pub\":\"").append(b64(kp.getPublic().getEncoded())).append("\",\"now\":").append(NOW).append(",\"tz\":").append(TZ).append(",\n\"tags\":{");
        for (String s : new String[]{"abc", "pc-seed-1", "pc-seed-2", "9774d56d682e549c", "0000"}) sb.append("\"").append(s).append("\":\"").append(LicenseCodec.deviceCode(LicenseCodec.deviceTag(s))).append("\",");
        sb.setLength(sb.length() - 1);
        sb.append("},\n\"tokens\":[\n");
        PrivateKey k = kp.getPrivate();
        add("v4 date limite (appareil lie)", "pc-seed-1", LicenseCodec.createUntil(k, id, day("2027-03-01"), mine), kp.getPublic());
        add("v5 date + heure limite 12:00", "pc-seed-1", LicenseCodec.createUntilAt(k, id, day("2027-03-01"), 72, mine), kp.getPublic());
        add("v5 fin de journee (144)", "pc-seed-1", LicenseCodec.createUntilAt(k, id, day("2027-01-05"), 144, mine), kp.getPublic());
        add("v5 depasse aujourd'hui (heure limite 01:00)", "pc-seed-1", LicenseCodec.createUntilAt(k, id, day("2026-12-20"), 6, mine), kp.getPublic());
        add("autre appareil", "pc-seed-1", LicenseCodec.createUntil(k, id, day("2027-03-01"), notMine), kp.getPublic());
        add("date depassee", "pc-seed-1", LicenseCodec.createUntil(k, id, day("2026-12-01"), mine), kp.getPublic());
        add("public court (promo 15 j)", "pc-seed-1", LicenseCodec.createUntil(k, id, day("2027-01-04"), none), kp.getPublic());
        add("public trop long", "pc-seed-1", LicenseCodec.createUntil(k, id, day("2027-06-01"), none), kp.getPublic());
        add("ancien format duree (v3)", "pc-seed-1", LicenseCodec.create(k, id, 30, mine), kp.getPublic());
        add("ancien format v1", "pc-seed-1", LicenseCodec.createLegacy(k, id, 30, mine), kp.getPublic());
        add("ancien format date v2", "pc-seed-1", LicenseCodec.createLegacyUntil(k, id, day("2027-03-01"), mine), kp.getPublic());
        add("signe par une autre cle", "pc-seed-1", LicenseCodec.createUntil(other.getPrivate(), id, day("2027-03-01"), mine), kp.getPublic());
        String good = LicenseCodec.createUntil(k, id, day("2027-03-01"), mine);
        add("tronque", "pc-seed-1", good.substring(0, good.length() - 10), kp.getPublic());
        add("illisible", "pc-seed-1", "ceci n'est pas un jeton 1 8 0", kp.getPublic());
        sb.append("\n]}\n");
        java.nio.file.Files.write(java.nio.file.Paths.get(a[0]), sb.toString().getBytes("UTF-8"));
        System.out.println("ecrit " + a[0]);
    }
}
