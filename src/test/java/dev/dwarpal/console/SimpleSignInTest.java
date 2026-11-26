package dev.dwarpal.console;

import dev.dwarpal.console.ConsoleFixture.Resp;
import dev.dwarpal.console.ConsoleFixture.Sess;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The simple sign-in of the lab (the security-key PIN switched off): the password alone opens a session, the console is
 * open by default, and a person who registers a passkey gets the passkey checks back. Wrong passwords are still refused.
 */
class SimpleSignInTest {

    private static final String PASSKEY = "simple-sign-in-passkey";
    private static final String NO_PIN = "none";

    private ConsoleFixture f;

    @BeforeEach
    void start() throws Exception {
        f = ConsoleFixture.startWithAuth((b, auth) -> {
            b.passkeyLock(Duration.ofMinutes(15));
            auth.pinless(true);
        }, ConsoleSettings.defaults().fastHashing());
    }

    @AfterEach
    void stop() {
        f.close();
    }

    private Sess signIn(String id) throws Exception {
        Resp r = f.login(id, f.person(id).password(), NO_PIN);
        assertEquals(200, r.status(), r.body());
        return new Sess(ConsoleFixture.cookieValue(r), r.field("csrf"), id);
    }

    private Resp search(Sess s) throws Exception {
        return f.post("/console/api/soc/search", s, "{\"query\":\"*\",\"from\":\"2026-11-01T00:00:00Z\",\"to\":\"2026-11-08T00:00:00Z\",\"limit\":5}");
    }

    @Test
    void thePasswordAloneSignsInAndAWrongOneIsStillRefused() throws Exception {
        Resp first = f.post("/console/api/session/login", null, "{\"user\":\"ana\",\"password\":\"" + f.person("ana").password() + "\"}");
        assertEquals(200, first.status());
        assertTrue(first.body().contains("\"kind\":\"none\""), first.body());
        signIn("ana");
        assertEquals(401, f.login("ana", "not-the-password-at-all", NO_PIN).status());
        assertEquals(401, f.login("nobody", "not-the-password-at-all", NO_PIN).status());
    }

    @Test
    void withoutAPasskeyTheConsoleIsOpenAndWithOneThePasskeyIsAskedAgain() throws Exception {
        Sess s = signIn("ana");
        Resp me = f.get("/console/api/me", s);
        assertTrue(me.body().contains("\"simple\":true") && me.body().contains("\"passkeyNeeded\":false"), me.body());
        assertEquals(200, search(s).status(), "open by default");
        assertEquals(200, f.get("/console/api/audit/records?after=0&limit=5", s).status());

        assertEquals(200, f.post("/console/api/profile/passkey", s, "{\"password\":\"" + f.person("ana").password()
                + "\",\"pin\":\"" + NO_PIN + "\",\"passkey\":\"" + PASSKEY + "\"}").status(), "no PIN asked to register");
        assertEquals(423, search(s).status(), "a registered passkey guards the confidential views again");
        assertEquals(200, f.post("/console/api/session/unlock", s, "{\"passkey\":\"" + PASSKEY + "\"}").status());
        assertEquals(200, search(s).status());
    }

    @Test
    void aLeadElevatesWithAReasonAndAnAnalystStillCannot() throws Exception {
        String body = "{\"pin\":\"" + NO_PIN + "\",\"passkey\":\"" + NO_PIN + "\",\"reason\":\"approving the finance request\"}";
        assertEquals(403, f.post("/console/api/session/elevate", signIn("ana"), body).status());
        assertEquals(403, f.post("/console/api/session/elevate", signIn("uma"), body).status());
        Resp lead = f.post("/console/api/session/elevate", signIn("cleo"), body);
        assertEquals(200, lead.status(), lead.body());
        assertEquals(400, f.post("/console/api/session/elevate", signIn("cleo"),
                "{\"pin\":\"none\",\"passkey\":\"none\",\"reason\":\"x\"}").status(), "a reason is still required");
    }

    @Test
    void aBackupCodeSetsANewPasswordWithoutAnyPin() throws Exception {
        Sess s = signIn("ana");
        Resp made = f.post("/console/api/profile/backup-codes", s, "{\"password\":\"" + f.person("ana").password()
                + "\",\"pin\":\"" + NO_PIN + "\"}");
        assertEquals(200, made.status(), made.body());
        String code = ((dev.dwarpal.wire.JsonValue.JString) ((dev.dwarpal.wire.JsonValue.JArray) ((dev.dwarpal.wire.JsonValue.JObject)
                made.json()).get("codes").orElseThrow()).elements().get(0)).value();
        Resp ticket = f.post("/console/api/session/recover/code", null, "{\"user\":\"ana\",\"code\":\"" + code + "\"}");
        assertEquals(200, ticket.status(), ticket.body());
        assertTrue(ticket.body().contains("\"pinNeeded\":false"), ticket.body());
        Resp done = f.post("/console/api/session/recover", null, "{\"ticket\":\"" + ticket.field("ticket")
                + "\",\"newPassword\":\"a-much-longer-secret-9\",\"newPin\":\"" + NO_PIN + "\"}");
        assertEquals(200, done.status(), done.body());
        assertEquals(200, f.login("ana", "a-much-longer-secret-9", NO_PIN).status());
        assertEquals(401, f.login("ana", f.person("ana").password(), NO_PIN).status(), "the old password is gone");
    }

    @Test
    void changingThePasswordNeedsTheCurrentPasswordOnly() throws Exception {
        Sess s = signIn("ben");
        Resp wrong = f.post("/console/api/profile/password", s, "{\"password\":\"not-the-password-at-all\",\"pin\":\"" + NO_PIN
                + "\",\"newPassword\":\"a-much-longer-secret-9\"}");
        assertEquals(401, wrong.status());
        Resp right = f.post("/console/api/profile/password", s, "{\"password\":\"" + f.person("ben").password() + "\",\"pin\":\""
                + NO_PIN + "\",\"newPassword\":\"a-much-longer-secret-9\"}");
        assertEquals(200, right.status(), right.body());
        assertEquals(200, f.login("ben", "a-much-longer-secret-9", NO_PIN).status());
    }
}
