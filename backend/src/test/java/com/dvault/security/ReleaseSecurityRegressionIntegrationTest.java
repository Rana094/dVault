package com.dvault.security;

import com.dvault.auth.AuthRequests;
import com.dvault.auth.RegistrationService;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "dvault.analytics.recovery-enabled=false",
    "spring.datasource.hikari.maximum-pool-size=4"
})
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class ReleaseSecurityRegressionIntegrationTest {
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
    @Autowired JdbcTemplate jdbc;

    AccountPrincipal member;
    AccountPrincipal admin;

    @BeforeEach
    void setUp() {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("release-member@example.com", "long-release-password"));
        registration.register(new AuthRequests.Credentials("release-admin@example.com", "long-release-password"));
        var memberEntity = users.findByEmail("release-member@example.com").orElseThrow();
        var adminEntity = users.findByEmail("release-admin@example.com").orElseThrow();
        jdbc.update(
            "INSERT INTO user_roles(user_id, role_id) SELECT ?, id FROM roles WHERE name = 'ADMIN'",
            adminEntity.getId()
        );
        member = new AccountPrincipal(users.findByEmail("release-member@example.com").orElseThrow());
        admin = new AccountPrincipal(users.findByEmail("release-admin@example.com").orElseThrow());
    }

    @Test
    void anonymousRequestsAreDeniedAcrossAllPrivateApisWhilePublicAllowlistWorks() throws Exception {
        mvc.perform(get("/api/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"));
        mvc.perform(get("/s"))
            .andExpect(status().isOk())
            .andExpect(forwardedUrl("/index.html"));

        for (String path : new String[] {
            "/api/auth/session",
            "/api/users/me",
            "/api/files",
            "/api/folders",
            "/api/shared-files",
            "/api/shares",
            "/api/urls",
            "/api/analytics",
            "/api/admin/users",
            "/api/admin/summary"
        }) {
            mvc.perform(get(path))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401))
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"))
                .andExpect(jsonPath("$.path").value(path));
        }
    }

    @Test
    void adminRoleIsEnforcedAndAdminCannotAccessPrivateMemberFilesOrLinks() throws Exception {
        mvc.perform(get("/api/admin/summary").with(user(member))).andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/users").with(user(member))).andExpect(status().isForbidden());
        mvc.perform(patch("/api/admin/users/" + admin.getAccountId() + "/status")
                .with(user(member))
                .with(csrf())
                .contentType("application/json")
                .content("{\"status\":\"SUSPENDED\"}"))
            .andExpect(status().isForbidden());

        var uploaded = mvc.perform(multipart("/api/files")
                .file(new MockMultipartFile("file", "private-note.txt", "text/plain", "secret-body".getBytes(StandardCharsets.UTF_8)))
                .with(user(member))
                .with(csrf()))
            .andExpect(status().isCreated())
            .andReturn();
        long fileId = mapper.readTree(uploaded.getResponse().getContentAsString()).get("id").asLong();

        var urlResult = mvc.perform(post("/api/urls")
                .with(user(member))
                .with(csrf())
                .contentType("application/json")
                .content("{\"targetUrl\":\"https://example.org/private\",\"alias\":\"member-private\",\"active\":true}"))
            .andExpect(status().isCreated())
            .andReturn();
        long urlId = mapper.readTree(urlResult.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/api/admin/summary").with(user(admin)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.users").value(2))
            .andExpect(jsonPath("$.files").value(1));
        mvc.perform(get("/api/admin/users").with(user(admin)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content[0].passwordHash").doesNotExist());

        mvc.perform(get("/api/files/" + fileId).with(user(admin))).andExpect(status().isNotFound());
        mvc.perform(get("/api/files/" + fileId + "/download").with(user(admin))).andExpect(status().isNotFound());
        mvc.perform(get("/api/urls/" + urlId).with(user(admin))).andExpect(status().isNotFound());
    }

    @Test
    void suspendingAccountImmediatelyInvalidatesActiveSessionAcrossAllModules() throws Exception {
        var csrfRes = mvc.perform(get("/api/auth/csrf")).andExpect(status().isOk()).andReturn();
        var session = (MockHttpSession) csrfRes.getRequest().getSession(false);
        var csrfJson = mapper.readTree(csrfRes.getResponse().getContentAsString());

        var loginRes = mvc.perform(post("/api/auth/login")
                .session(session)
                .header(csrfJson.get("headerName").asText(), csrfJson.get("token").asText())
                .contentType("application/json")
                .content(mapper.writeValueAsString(Map.of(
                    "email", "release-member@example.com",
                    "password", "long-release-password"
                ))))
            .andExpect(status().isOk())
            .andReturn();
        var authedSession = (MockHttpSession) loginRes.getRequest().getSession(false);

        mvc.perform(get("/api/users/me").session(authedSession)).andExpect(status().isOk());
        mvc.perform(get("/api/analytics").session(authedSession)).andExpect(status().isOk());

        mvc.perform(patch("/api/admin/users/" + member.getAccountId() + "/status")
                .with(user(admin))
                .with(csrf())
                .contentType("application/json")
                .content("{\"status\":\"SUSPENDED\"}"))
            .andExpect(status().isNoContent());

        for (String path : new String[] {
            "/api/users/me",
            "/api/files",
            "/api/shares",
            "/api/urls",
            "/api/analytics"
        }) {
            mvc.perform(get(path).session(authedSession))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        }
    }

    @Test
    void csrfEnforcementAndSecurityHeadersApplyAcrossMutationsAndSensitiveViews() throws Exception {
        mvc.perform(post("/api/auth/register")
                .contentType("application/json")
                .content("{\"email\":\"nocsrf@example.com\",\"password\":\"long-release-password\"}"))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/urls")
                .with(user(member))
                .contentType("application/json")
                .content("{\"targetUrl\":\"https://example.org\",\"alias\":\"no-csrf-link\",\"active\":true}"))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/public/shares/redeem")
                .contentType("application/json")
                .content("{\"token\":\"" + "a".repeat(64) + "\"}"))
            .andExpect(status().isForbidden());

        mvc.perform(get("/api/analytics").with(user(member)))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "no-store"))
            .andExpect(header().string("X-Content-Type-Options", "nosniff"))
            .andExpect(header().string("X-Frame-Options", "DENY"));
    }
}
