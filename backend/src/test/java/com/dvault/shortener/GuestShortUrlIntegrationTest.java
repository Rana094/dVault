package com.dvault.shortener;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "dvault.guest.url-attempts-per-minute=1000",
        "dvault.guest.cleanup-interval-ms=3600000"
})
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class GuestShortUrlIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired GuestShortUrlRepository repository;
    @Autowired GuestShortUrlCleanupScheduler scheduler;

    @BeforeEach
    void clean() {
        repository.deleteAll();
    }

    @Test
    void anonymousShortenThenRedirectIncrementsClickCount() throws Exception {
        var createResult = mvc.perform(post("/api/public/guest-urls")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("targetUrl", "https://example.org/docs/guide"))))
                .andExpect(status().isCreated())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.targetUrl").value("https://example.org/docs/guide"))
                .andExpect(jsonPath("$.ttlSeconds").value(600))
                .andExpect(jsonPath("$.alias").isNotEmpty())
                .andReturn();

        String alias = mapper.readTree(createResult.getResponse().getContentAsString()).get("alias").asText();
        assertTrue(alias.matches("[a-z0-9][a-z0-9_-]{2,31}"));
        assertEquals(1, repository.count());

        mvc.perform(get("/u/" + alias))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", "https://example.org/docs/guide"));

        assertEquals(1L, repository.findByAlias(alias).orElseThrow().getClickCount());
    }

    @Test
    void rejectsUnsafeOrMalformedTargetUrls() throws Exception {
        for (String badUrl : new String[]{
                "javascript:alert(1)",
                "ftp://example.org/file",
                "https://user:pass@example.org",
                "not-a-url"
        }) {
            mvc.perform(post("/api/public/guest-urls")
                            .with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(mapper.writeValueAsString(Map.of("targetUrl", badUrl))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("INVALID_TARGET_URL"));
        }
        assertEquals(0, repository.count());
    }

    @Test
    void expiredGuestShortUrlReturnsGoneAndPurgesDatabaseRow() throws Exception {
        Instant past = Instant.now().minusSeconds(10);
        repository.saveAndFlush(new GuestShortUrl(
                "oldguest1",
                "https://example.org/expired",
                past,
                past.minusSeconds(600)));

        mvc.perform(get("/u/oldguest1"))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("URL_UNAVAILABLE"));

        assertEquals(0, repository.count());

        mvc.perform(get("/u/oldguest1"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("URL_NOT_FOUND"));
    }

    @Test
    void scheduledSweeperDeletesExpiredGuestShortUrlsAndKeepsActiveOnes() {
        Instant now = Instant.now();
        repository.saveAndFlush(new GuestShortUrl("staleurl1", "https://example.org/stale", now.minusSeconds(5), now.minusSeconds(605)));
        repository.saveAndFlush(new GuestShortUrl("freshurl1", "https://example.org/fresh", now.plusSeconds(500), now));

        scheduler.cleanupExpiredGuestShortUrls();

        assertEquals(1, repository.count());
        assertTrue(repository.findByAlias("freshurl1").isPresent());
        assertTrue(repository.findByAlias("staleurl1").isEmpty());
    }
}
