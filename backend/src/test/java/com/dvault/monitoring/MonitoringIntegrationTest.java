package com.dvault.monitoring;

import com.dvault.auth.AuthRequests;
import com.dvault.auth.RegistrationService;
import com.dvault.security.AccountPrincipal;
import com.dvault.sharing.RedemptionInput;
import com.dvault.sharing.ShareDtos;
import com.dvault.sharing.ShareLink;
import com.dvault.sharing.ShareService;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.actuate.observability.AutoConfigureObservability;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "dvault.monitoring.scrape-token=test-only-scrape-token-minimum-16",
    "dvault.analytics.recovery-enabled=false",
    "spring.datasource.hikari.maximum-pool-size=4"
})
@AutoConfigureMockMvc
@AutoConfigureObservability
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class MonitoringIntegrationTest {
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
    @Autowired ShareService shares;
    @Autowired JdbcTemplate jdbc;

    AccountPrincipal member;
    AccountPrincipal admin;

    @BeforeEach
    void setUp() {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("metrics-user@example.com", "long-metrics-password"));
        registration.register(new AuthRequests.Credentials("metrics-admin@example.com", "long-metrics-password"));
        var adminEntity = users.findByEmail("metrics-admin@example.com").orElseThrow();
        jdbc.update(
            "INSERT INTO user_roles(user_id, role_id) SELECT ?, id FROM roles WHERE name = 'ADMIN'",
            adminEntity.getId()
        );
        member = new AccountPrincipal(users.findByEmail("metrics-user@example.com").orElseThrow());
        admin = new AccountPrincipal(users.findByEmail("metrics-admin@example.com").orElseThrow());
    }

    private double metricValue(String body, String metricName) {
        Matcher matcher = Pattern.compile("^" + Pattern.quote(metricName) + "\\{[^}]*}\\s+([0-9.eE+-]+)$", Pattern.MULTILINE)
            .matcher(body);
        assertTrue(matcher.find(), "Expected metric " + metricName + " in Prometheus output");
        return Double.parseDouble(matcher.group(1));
    }

    @Test
    void actuatorEndpointsDenyAnonymousRegularUsersAndInvalidTokens() throws Exception {
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isUnauthorized());
        mvc.perform(get("/actuator/health")).andExpect(status().isUnauthorized());
        mvc.perform(get("/actuator/prometheus").with(user(member))).andExpect(status().isForbidden());
        mvc.perform(get("/actuator/health").with(user(member))).andExpect(status().isForbidden());
        mvc.perform(get("/actuator/prometheus").header("Authorization", "Bearer wrong-token-value"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void adminAndConfiguredScraperTokenCanReadMetricsWithoutGrantingAdminApiAccess() throws Exception {
        mvc.perform(get("/actuator/health").with(user(admin)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"))
            .andExpect(jsonPath("$.components").doesNotExist());

        mvc.perform(get("/actuator/prometheus").with(user(admin)))
            .andExpect(status().isOk())
            .andExpect(content().string(containsString("dvault_short_url_redirects_total")));

        mvc.perform(get("/actuator/prometheus")
                .header("Authorization", "Bearer test-only-scrape-token-minimum-16"))
            .andExpect(status().isOk())
            .andExpect(content().string(containsString("dvault_share_downloads_total")));

        mvc.perform(get("/api/admin/summary")
                .header("Authorization", "Bearer test-only-scrape-token-minimum-16"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void committedRedirectsAndShareDownloadsIncrementSafePrometheusCounters() throws Exception {
        String before = mvc.perform(get("/actuator/prometheus")
                .header("Authorization", "Bearer test-only-scrape-token-minimum-16"))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        double redirectsBefore = metricValue(before, "dvault_short_url_redirects_total");
        double downloadsBefore = metricValue(before, "dvault_share_downloads_total");

        mvc.perform(post("/api/urls")
                .with(user(member))
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(Map.of(
                    "targetUrl", "https://example.org/metrics-target",
                    "alias", "metrics-link",
                    "active", true
                ))))
            .andExpect(status().isCreated());
        mvc.perform(get("/u/metrics-link")).andExpect(status().isFound());

        var uploaded = mvc.perform(multipart("/api/files")
                .file(new MockMultipartFile("file", "metrics.txt", "text/plain", "hello".getBytes(StandardCharsets.UTF_8)))
                .with(user(member))
                .with(csrf()))
            .andExpect(status().isCreated())
            .andReturn();
        long fileId = mapper.readTree(uploaded.getResponse().getContentAsString()).get("id").asLong();
        var share = shares.create(member.getAccountId(),
            new ShareDtos.Input(fileId, ShareLink.Policy.PUBLIC, null, null, 1L, false, false));

        var pending = mvc.perform(post("/api/public/shares/download")
                .with(csrf())
                .contentType("application/json")
                .content(mapper.writeValueAsString(new RedemptionInput(share.token(), null, null))))
            .andExpect(request().asyncStarted())
            .andReturn();
        mvc.perform(asyncDispatch(pending)).andExpect(status().isOk());

        String after = mvc.perform(get("/actuator/prometheus")
                .header("Authorization", "Bearer test-only-scrape-token-minimum-16"))
            .andExpect(status().isOk())
            .andExpect(content().string(not(containsString("metrics-link"))))
            .andExpect(content().string(not(containsString(share.token()))))
            .andExpect(content().string(not(containsString("metrics-user@example.com"))))
            .andReturn().getResponse().getContentAsString();

        assertEquals(redirectsBefore + 1.0, metricValue(after, "dvault_short_url_redirects_total"));
        assertEquals(downloadsBefore + 1.0, metricValue(after, "dvault_share_downloads_total"));
    }
}
