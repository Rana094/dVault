package com.dvault.sharing;

import com.dvault.auth.AuthRequests;
import com.dvault.auth.RegistrationService;
import com.dvault.security.AccountPrincipal;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "dvault.sharing.code-hmac-key=test-only-hmac-key-at-least-32-bytes",
    "dvault.sharing.attempts-per-minute=1000",
    "dvault.analytics.recovery-enabled=false",
    "spring.datasource.hikari.maximum-pool-size=4"
})
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class SharingAndRedirectLifecycleIntegrationTest {
    @TempDir
    static Path storageDir;

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry props) {
        props.add("dvault.storage.local.root-dir", () -> storageDir.toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration;
    @Autowired ShareLinkRepository shares;
    @Autowired JdbcTemplate jdbc;

    AccountPrincipal owner;
    AccountPrincipal reader;
    long fileId;
    final byte[] payload = "dVault A7 lifecycle payload".getBytes(StandardCharsets.UTF_8);

    @BeforeEach
    void setUp() throws Exception {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("lifecycle-owner@example.com", "long-test-password"));
        registration.register(new AuthRequests.Credentials("lifecycle-reader@example.com", "long-test-password"));
        owner = new AccountPrincipal(users.findByEmail("lifecycle-owner@example.com").orElseThrow());
        reader = new AccountPrincipal(users.findByEmail("lifecycle-reader@example.com").orElseThrow());
        var uploaded = mvc.perform(multipart("/api/files")
                .file(new MockMultipartFile("file", "demo-report.txt", "text/plain", payload))
                .with(user(owner))
                .with(csrf()))
            .andExpect(status().isCreated())
            .andReturn();
        fileId = mapper.readTree(uploaded.getResponse().getContentAsString()).get("id").asLong();
    }

    private CreatedShare createShare(String policy, String password, Long maxDownloads, boolean codeEnabled) throws Exception {
        var body = new java.util.LinkedHashMap<String, Object>();
        body.put("fileId", fileId);
        body.put("policy", policy);
        body.put("password", password);
        body.put("expiresAt", null);
        body.put("maxDownloads", maxDownloads);
        body.put("codeEnabled", codeEnabled);
        body.put("revoked", false);
        var result = mvc.perform(post("/api/shares")
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(body)))
            .andExpect(status().isCreated())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andReturn();
        var json = mapper.readTree(result.getResponse().getContentAsString());
        return new CreatedShare(
            json.get("share").get("id").asLong(),
            json.get("token").asText(),
            json.get("code").isNull() ? null : json.get("code").asText()
        );
    }

    private MockHttpServletRequestBuilder publicPost(String action, RedemptionInput input) throws Exception {
        return post("/api/public/shares/" + action)
            .with(csrf())
            .contentType("application/json")
            .content(mapper.writeValueAsString(input));
    }

    private void expectStreamedDownload(MockHttpServletRequestBuilder requestBuilder) throws Exception {
        var pending = mvc.perform(requestBuilder)
            .andExpect(request().asyncStarted())
            .andReturn();
        mvc.perform(asyncDispatch(pending))
            .andExpect(status().isOk())
            .andExpect(content().bytes(payload))
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(header().string("Referrer-Policy", "no-referrer"))
            .andExpect(header().string("X-Content-Type-Options", "nosniff"))
            .andExpect(header().string("Content-Disposition", Matchers.startsWith("attachment")));
    }

    @Test
    void guestAndPasswordShareLifecycleStreamsBytesAndUpdatesOwnerAnalytics() throws Exception {
        mvc.perform(get("/s")).andExpect(status().isOk()).andExpect(forwardedUrl("/index.html"));
        var publicShare = createShare("PUBLIC", null, 1L, true);
        var passwordShare = createShare("PASSWORD", "initial-share-pass-1", null, true);

        var publicToken = new RedemptionInput(publicShare.token(), null, null);
        mvc.perform(publicPost("redeem", publicToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.filename").value("demo-report.txt"))
            .andExpect(jsonPath("$.policy").value("PUBLIC"));
        mvc.perform(get("/api/analytics").with(user(owner)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.downloads").value(0))
            .andExpect(jsonPath("$.shares").value(2));

        expectStreamedDownload(publicPost("download", publicToken));
        mvc.perform(publicPost("download", publicToken))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("SHARE_UNAVAILABLE"));

        String lowercaseCode = passwordShare.code().toLowerCase(Locale.ROOT);
        mvc.perform(publicPost("redeem", new RedemptionInput(null, lowercaseCode, "wrong-password-value")))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("SHARE_DENIED"));
        var validCode = new RedemptionInput(null, lowercaseCode, "initial-share-pass-1");
        mvc.perform(publicPost("redeem", validCode))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.policy").value("PASSWORD"));
        expectStreamedDownload(publicPost("download", validCode));

        var rotatePassword = Map.of(
            "fileId", fileId,
            "policy", "PASSWORD",
            "password", "rotated-share-pass-2",
            "codeEnabled", true,
            "revoked", false
        );
        mvc.perform(put("/api/shares/" + passwordShare.id())
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(rotatePassword)))
            .andExpect(status().isOk());
        mvc.perform(publicPost("redeem", validCode)).andExpect(status().isForbidden());
        mvc.perform(publicPost("redeem", new RedemptionInput(null, lowercaseCode, "rotated-share-pass-2")))
            .andExpect(status().isOk());

        mvc.perform(get("/api/analytics").with(user(owner)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.clicks").value(0))
            .andExpect(jsonPath("$.downloads").value(2))
            .andExpect(jsonPath("$.pendingEvents").value(0))
            .andExpect(jsonPath("$.shares").value(2));
        mvc.perform(get("/api/analytics").with(user(reader)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.downloads").value(0))
            .andExpect(jsonPath("$.shares").value(0));
    }

    @Test
    void restrictedShareLifecycleEnforcesReadGrantsRevocationAndAnalyticsIsolation() throws Exception {
        var restricted = createShare("RESTRICTED", null, null, false);
        var tokenInput = new RedemptionInput(restricted.token(), null, null);

        mvc.perform(publicPost("redeem", tokenInput)).andExpect(status().isForbidden());
        mvc.perform(publicPost("redeem", tokenInput).with(user(reader))).andExpect(status().isForbidden());
        mvc.perform(get("/api/analytics").with(user(owner)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.downloads").value(0));

        mvc.perform(post("/api/files/" + fileId + "/permissions")
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(Map.of("email", reader.getUsername()))))
            .andExpect(status().isCreated());
        mvc.perform(publicPost("redeem", tokenInput).with(user(reader)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.policy").value("RESTRICTED"));
        expectStreamedDownload(publicPost("download", tokenInput).with(user(reader)));
        assertEquals(1, shares.findById(restricted.id()).orElseThrow().downloadCount);

        mvc.perform(delete("/api/files/" + fileId + "/permissions/" + reader.getAccountId())
                .with(user(owner))
                .with(csrf()))
            .andExpect(status().isNoContent());
        mvc.perform(publicPost("download", tokenInput).with(user(reader))).andExpect(status().isForbidden());

        mvc.perform(post("/api/files/" + fileId + "/permissions")
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(Map.of("email", reader.getUsername()))))
            .andExpect(status().isCreated());
        mvc.perform(post("/api/shares/" + restricted.id() + "/revoke")
                .with(user(owner))
                .with(csrf()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.revokedAt").isNotEmpty());
        mvc.perform(publicPost("redeem", tokenInput).with(user(reader)))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("SHARE_UNAVAILABLE"));
        mvc.perform(publicPost("download", tokenInput).with(user(reader)))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("SHARE_UNAVAILABLE"));

        mvc.perform(delete("/api/shares/" + restricted.id()).with(user(owner)).with(csrf()))
            .andExpect(status().isNoContent());
        mvc.perform(publicPost("redeem", tokenInput).with(user(reader))).andExpect(status().isNotFound());
        mvc.perform(get("/api/analytics").with(user(owner)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.downloads").value(1))
            .andExpect(jsonPath("$.shares").value(0))
            .andExpect(jsonPath("$.pendingEvents").value(0));
    }

    @Test
    void expiredShareAndShortUrlLifecycleEnforcesGoneAndPreservesAnalytics() throws Exception {
        var createdUrl = mvc.perform(post("/api/urls")
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(Map.of(
                    "targetUrl", "https://example.org/demo-guide",
                    "alias", "demo-guide",
                    "active", true
                ))))
            .andExpect(status().isCreated())
            .andReturn();
        long urlId = mapper.readTree(createdUrl.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/u/demo-guide"))
            .andExpect(status().isFound())
            .andExpect(header().string("Location", "https://example.org/demo-guide"))
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(header().string("Referrer-Policy", "no-referrer"));
        mvc.perform(get("/api/analytics").with(user(owner)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.clicks").value(1))
            .andExpect(jsonPath("$.shortLinks").value(1));

        mvc.perform(put("/api/urls/" + urlId)
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(Map.of(
                    "targetUrl", "https://example.org/demo-guide",
                    "alias", "demo-guide",
                    "active", false
                ))))
            .andExpect(status().isOk());
        mvc.perform(get("/u/demo-guide"))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("URL_UNAVAILABLE"));

        jdbc.update("UPDATE short_urls SET active = true, expires_at = ? WHERE id = ?",
            Timestamp.from(Instant.now().minusSeconds(10)), urlId);
        mvc.perform(get("/u/demo-guide"))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("URL_UNAVAILABLE"));

        mvc.perform(delete("/api/urls/" + urlId).with(user(owner)).with(csrf()))
            .andExpect(status().isNoContent());
        mvc.perform(get("/u/demo-guide")).andExpect(status().isNotFound());

        var share = createShare("PUBLIC", null, null, false);
        var storedShare = shares.findById(share.id()).orElseThrow();
        storedShare.expiresAt = Instant.now().minusSeconds(10);
        shares.saveAndFlush(storedShare);
        var tokenInput = new RedemptionInput(share.token(), null, null);
        mvc.perform(publicPost("redeem", tokenInput))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("SHARE_EXPIRED"));
        mvc.perform(publicPost("download", tokenInput))
            .andExpect(status().isGone())
            .andExpect(jsonPath("$.code").value("SHARE_EXPIRED"));

        var reactivate = new java.util.LinkedHashMap<String, Object>();
        reactivate.put("fileId", fileId);
        reactivate.put("policy", "PUBLIC");
        reactivate.put("password", null);
        reactivate.put("expiresAt", null);
        reactivate.put("maxDownloads", null);
        reactivate.put("codeEnabled", false);
        reactivate.put("revoked", false);
        mvc.perform(put("/api/shares/" + share.id())
                .with(user(owner))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(reactivate)))
            .andExpect(status().isOk());
        expectStreamedDownload(publicPost("download", tokenInput));

        mvc.perform(get("/api/analytics").with(user(owner)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.clicks").value(1))
            .andExpect(jsonPath("$.downloads").value(1))
            .andExpect(jsonPath("$.shortLinks").value(0))
            .andExpect(jsonPath("$.shares").value(1))
            .andExpect(jsonPath("$.pendingEvents").value(0));
    }

    private record CreatedShare(long id, String token, String code) {}
}
