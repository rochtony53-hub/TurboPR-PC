package mg.turbobot;

import java.security.*;
import java.security.spec.*;
import java.util.*;

/**
 * Genere (avec le VRAI LicenseCodec de TurboBot) des jetons signes par une cle de TEST, pour verifier que
 * core/license.js comprend exactement le meme format. Aucune vraie cle n'est utilisee.
 * Usage : javac -d out <TurboBot>/app/src/main/java/mg/turbobot/LicenseCodec.java tests/java/LicenseGen.java && java -cp out mg.turbobot.LicenseGen > tests/vectors/license-vectors.json
 */
public final class LicenseGen {
    static String q(String s) { return "\"" + s + "\""; }
    static byte[] id(int n) { byte[] b = new byte[8]; for (int i = 0; i < 8; i++) b[i] = (byte) (n * 17 + i * 5 + 1); return b; }
    static long day(int y, int m, int d) { return java.time.LocalDate.of(y, m, d).toEpochDay(); }

    public static void main(String[] a) throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"), new SecureRandom());
        KeyPair kp = g.generateKeyPair();
        String pub = Base64.getEncoder().encodeToString(kp.getPublic().getEncoded());
        String seed1 = "pc:test-device-1", seed2 = "pc:test-device-2";
        byte[] t1 = LicenseCodec.deviceTag(seed1), t2 = LicenseCodec.deviceTag(seed2), zero = new byte[4];
        List<String> toks = new ArrayList<>();
        toks.add("{\"name\":\"until_2030_dev1\"," + "\"token\":" + q(LicenseCodec.createUntil(kp.getPrivate(), id(1), day(2030, 1, 1), t1)) + ",\"endDay\":" + day(2030, 1, 1) + ",\"units\":144,\"device\":\"dev1\"}");
        toks.add("{\"name\":\"untilAt_2027-03-10_12h_dev1\"," + "\"token\":" + q(LicenseCodec.createUntilAt(kp.getPrivate(), id(2), day(2027, 3, 10), 72, t1)) + ",\"endDay\":" + day(2027, 3, 10) + ",\"units\":72,\"device\":\"dev1\"}");
        toks.add("{\"name\":\"until_2030_dev2\"," + "\"token\":" + q(LicenseCodec.createUntil(kp.getPrivate(), id(3), day(2030, 1, 1), t2)) + ",\"endDay\":" + day(2030, 1, 1) + ",\"units\":144,\"device\":\"dev2\"}");
        toks.add("{\"name\":\"public_2027-01-10\"," + "\"token\":" + q(LicenseCodec.createUntil(kp.getPrivate(), id(4), day(2027, 1, 10), zero)) + ",\"endDay\":" + day(2027, 1, 10) + ",\"units\":144,\"device\":\"none\"}");
        toks.add("{\"name\":\"public_2027-06-01_too_long\"," + "\"token\":" + q(LicenseCodec.createUntil(kp.getPrivate(), id(5), day(2027, 6, 1), zero)) + ",\"endDay\":" + day(2027, 6, 1) + ",\"units\":144,\"device\":\"none\"}");
        toks.add("{\"name\":\"duration_v3_dev1\"," + "\"token\":" + q(LicenseCodec.create(kp.getPrivate(), id(6), 30, t1)) + ",\"endDay\":0,\"units\":0,\"device\":\"dev1\"}");
        toks.add("{\"name\":\"legacy_until_v2_dev1\"," + "\"token\":" + q(LicenseCodec.createLegacyUntil(kp.getPrivate(), id(7), day(2030, 1, 1), t1)) + ",\"endDay\":" + day(2030, 1, 1) + ",\"units\":144,\"device\":\"dev1\"}");
        toks.add("{\"name\":\"until_2026-12-10_dev1_passed\"," + "\"token\":" + q(LicenseCodec.createUntil(kp.getPrivate(), id(8), day(2026, 12, 10), t1)) + ",\"endDay\":" + day(2026, 12, 10) + ",\"units\":144,\"device\":\"dev1\"}");
        // Une AUTRE cle : un jeton qu'elle signe doit etre refuse (signature invalide)
        KeyPair kp2 = g.generateKeyPair();
        toks.add("{\"name\":\"signed_by_other_key\"," + "\"token\":" + q(LicenseCodec.createUntil(kp2.getPrivate(), id(9), day(2030, 1, 1), t1)) + ",\"endDay\":" + day(2030, 1, 1) + ",\"units\":144,\"device\":\"dev1\"}");
        System.out.println("{");
        System.out.println("\"note\":\"Cle de TEST generee par tests/java/LicenseGen.java : aucune relation avec la vraie cle de licence.\",");
        System.out.println("\"pubkey\":" + q(pub) + ",");
        System.out.println("\"seeds\":{\"dev1\":" + q(seed1) + ",\"dev2\":" + q(seed2) + "},");
        System.out.println("\"tags\":{\"dev1\":" + q(LicenseCodec.hex(t1)) + ",\"dev2\":" + q(LicenseCodec.hex(t2)) + "},");
        System.out.println("\"codes\":{\"dev1\":" + q(LicenseCodec.deviceCode(t1)) + ",\"dev2\":" + q(LicenseCodec.deviceCode(t2)) + "},");
        System.out.println("\"tokens\":[" + String.join(",\n", toks) + "]");
        System.out.println("}");
    }
}
