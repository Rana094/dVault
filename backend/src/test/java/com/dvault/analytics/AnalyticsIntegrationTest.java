package com.dvault.analytics;

import com.dvault.auth.*;
import com.dvault.security.AccountPrincipal;
import com.dvault.sharing.*;
import com.dvault.shortener.ShortUrlClickEvent;
import com.dvault.storage.StorageProvider;
import com.dvault.user.UserAccountRepository;
import com.dvault.vault.VaultFileRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="dvault.analytics.recovery-enabled=false") @AutoConfigureMockMvc
class AnalyticsIntegrationTest {
    @TempDir static Path storageDir;
    @DynamicPropertySource static void storage(DynamicPropertyRegistry props) { props.add("dvault.storage.local.root-dir",()->storageDir.toString()); }
    @Autowired MockMvc mvc; @Autowired ObjectMapper mapper; @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration; @Autowired ShareService shares; @Autowired StorageProvider storage;
    @Autowired VaultFileRepository files; @Autowired ApplicationEventPublisher events;
    @Autowired ClickLogRepository clicks; @Autowired DownloadLogRepository downloads;
    @Autowired PlatformTransactionManager transactions; @Autowired AnalyticsObserver observer; @Autowired JdbcTemplate jdbc;
    @MockitoSpyBean AnalyticsOutbox outbox;
    @MockitoSpyBean AnalyticsUsageRepository usage;
    AccountPrincipal owner,other; long fileId;
    TransactionTemplate tx() { return new TransactionTemplate(transactions); }
    @BeforeEach void setup() throws Exception {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("analytics-owner@example.com","long-test-password"));
        registration.register(new AuthRequests.Credentials("analytics-other@example.com","long-test-password"));
        owner=new AccountPrincipal(users.findByEmail("analytics-owner@example.com").orElseThrow());
        other=new AccountPrincipal(users.findByEmail("analytics-other@example.com").orElseThrow());
        var uploaded=mvc.perform(multipart("/api/files").file(new MockMultipartFile("file","test.bin","application/octet-stream",new byte[]{1,2})).with(user(owner)).with(csrf()))
            .andExpect(status().isCreated()).andReturn();
        fileId=mapper.readTree(uploaded.getResponse().getContentAsString()).get("id").asLong();
    }
    ShortUrlClickEvent click(Long account) { return new ShortUrlClickEvent(UUID.randomUUID(),Instant.now(),account,100L); }
    ShareDtos.Created share(Long limit) {
        return shares.create(owner.getAccountId(),new ShareDtos.Input(fileId,ShareLink.Policy.PUBLIC,null,null,limit,false,false));
    }
    void shortLink() throws Exception {
        mvc.perform(post("/api/urls").with(user(owner)).with(csrf()).contentType("application/json")
            .content("{\"targetUrl\":\"https://example.com/private-target\",\"alias\":\"analytics_link\",\"active\":true}"))
            .andExpect(status().isCreated());
    }
    @Test void commitOnlyDeliveryIsIdempotentAndRollbacksOrNontransactionalEventsAreIgnored() {
        var event=click(owner.getAccountId());
        tx().executeWithoutResult(status->{ events.publishEvent(event); events.publishEvent(event); assertEquals(0,clicks.count()); });
        assertEquals(1,clicks.count()); assertTrue(outbox.pending().isEmpty());
        tx().executeWithoutResult(status->events.publishEvent(event)); // Delivery replay after a prior commit.
        assertEquals(1,clicks.count());
        tx().executeWithoutResult(status->{events.publishEvent(click(owner.getAccountId()));status.setRollbackOnly();});
        events.publishEvent(click(owner.getAccountId()));
        assertEquals(1,clicks.count()); assertTrue(outbox.pending().isEmpty());
    }
    @Test void concurrentDuplicateTransactionsProduceOneLogAndNoPendingWork() throws Exception {
        var event=click(owner.getAccountId());
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var start=new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.Callable<Void> publish=()->{start.await();tx().executeWithoutResult(status->events.publishEvent(event));return null;};
            var first=pool.submit(publish); var second=pool.submit(publish); start.countDown();
            first.get(10,java.util.concurrent.TimeUnit.SECONDS);second.get(10,java.util.concurrent.TimeUnit.SECONDS);
        }
        assertEquals(1,clicks.count());assertTrue(outbox.pending().isEmpty());
    }
    @Test void realRedirectsAndDownloadsCountAcceptedActionsIncludingFailedTransfersOnly() throws Exception {
        shortLink(); mvc.perform(get("/u/analytics_link")).andExpect(status().isFound());
        mvc.perform(get("/u/not_present")).andExpect(status().isNotFound());
        var share=share(1L);
        var input=mapper.writeValueAsString(new RedemptionInput(share.token(),null,null));
        mvc.perform(post("/api/public/shares/redeem").with(csrf()).contentType("application/json").content(input)).andExpect(status().isOk());
        assertEquals(0,downloads.count());
        var pending=mvc.perform(post("/api/public/shares/download").with(csrf()).contentType("application/json").content(input))
            .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(pending)).andExpect(status().isOk()).andExpect(content().bytes(new byte[]{1,2}));
        mvc.perform(post("/api/public/shares/download").with(csrf()).contentType("application/json").content(input)).andExpect(status().isGone());
        var broken=share(1L); storage.delete(files.findById(fileId).orElseThrow().getObjectKey());
        mvc.perform(post("/api/public/shares/download").with(csrf()).contentType("application/json")
            .content(mapper.writeValueAsString(new RedemptionInput(broken.token(),null,null)))).andExpect(status().isServiceUnavailable());
        assertEquals(1,clicks.countByOwnerId(owner.getAccountId())); assertEquals(2,downloads.countByOwnerId(owner.getAccountId()));
        mvc.perform(delete("/api/files/"+fileId).with(user(owner)).with(csrf())).andExpect(status().isNoContent());
        assertEquals(2,downloads.count()); // Source removal preserves historical activity.
    }
    @Test void failedPostCommitWriteDoesNotFailRedirectAndRecoversFromDurableQueueAtomically() throws Exception {
        shortLink();
        doAnswer(invocation->{invocation.callRealMethod();throw new IllegalStateException("simulated failure after insert");}).when(outbox).recordAndRemove(any());
        mvc.perform(get("/u/analytics_link")).andExpect(status().isFound());
        assertEquals(0,clicks.count()); assertEquals(1,outbox.pendingCount(owner.getAccountId()));
        var eventId=outbox.pending().getFirst();
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM analytics_outbox WHERE event_id=?",Long.class,eventId));
        reset(outbox);
        new AnalyticsRecovery(outbox,observer).recover();
        new AnalyticsRecovery(outbox,observer).recover(); // A subsequent recovery pass cannot double count.
        assertEquals(1,clicks.count()); assertTrue(outbox.pending().isEmpty());
    }
    @Test void databaseFailureReturnsStandardRetryableErrorWithoutConnectionDetails() throws Exception {
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("sensitive-jdbc-details")).when(usage).usage(owner.getAccountId());
        mvc.perform(get("/api/analytics").with(user(owner))).andExpect(status().isServiceUnavailable())
            .andExpect(header().string("Cache-Control","no-store")).andExpect(jsonPath("$.code").value("ANALYTICS_UNAVAILABLE"))
            .andExpect(jsonPath("$.path").value("/api/analytics"))
            .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("sensitive-jdbc-details"))));
    }
    @Test void analyticsApiUsesSessionOwnershipAndRejectsAnonymousAndSuspendedAccounts() throws Exception {
        tx().executeWithoutResult(status->{events.publishEvent(click(owner.getAccountId()));events.publishEvent(click(owner.getAccountId()));events.publishEvent(click(other.getAccountId()));});
        mvc.perform(get("/api/analytics")).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        mvc.perform(get("/api/analytics?ownerId="+other.getAccountId()).with(user(owner)))
            .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
            .andExpect(jsonPath("$.clicks").value(2)).andExpect(jsonPath("$.files").value(1)).andExpect(jsonPath("$.usedBytes").value(2))
            .andExpect(jsonPath("$.downloads").value(0)).andExpect(jsonPath("$.pendingEvents").value(0)).andExpect(jsonPath("$.token").doesNotExist());
        mvc.perform(get("/api/analytics").with(user(other))).andExpect(jsonPath("$.clicks").value(1)).andExpect(jsonPath("$.files").value(0));
        jdbc.update("UPDATE users SET status='SUSPENDED' WHERE id=?",owner.getAccountId());
        mvc.perform(get("/api/analytics").with(user(owner))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        users.deleteAll(); assertEquals(0,clicks.count()); assertTrue(outbox.pending().isEmpty());
    }
}
