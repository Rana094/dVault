package com.dvault.sharing;

import com.dvault.auth.*;
import com.dvault.security.AccountPrincipal;
import com.dvault.user.UserAccountRepository;
import com.dvault.vault.FilePermissionService;
import com.dvault.storage.StorageProvider;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.*;
import org.springframework.test.context.event.*;
import org.springframework.test.web.servlet.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties={"dvault.sharing.code-hmac-key=test-only-hmac-key-at-least-32-bytes","dvault.sharing.attempts-per-minute=1000","spring.datasource.hikari.maximum-pool-size=8"})
@AutoConfigureMockMvc @RecordApplicationEvents @DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class ShareRedemptionIntegrationTest {
    @TempDir static Path storageDir;
    @DynamicPropertySource static void storage(DynamicPropertyRegistry props){props.add("dvault.storage.local.root-dir",()->storageDir.toString());}
    @Autowired RedemptionRateLimiter limiter;
    @Autowired MockMvc mvc; @Autowired ObjectMapper mapper; @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration; @Autowired ShareService shares; @Autowired ShareLinkRepository repository;
    @Autowired ShareRedemptionService redemption; @Autowired FilePermissionService permissions;
    @Autowired com.dvault.vault.VaultFileRepository files;
    @Autowired StorageProvider storage; @Autowired ApplicationEvents events;
    AccountPrincipal owner,reader; long fileId;
    final byte[] bytes={0,1,2,3,4};
    @BeforeEach void setup() throws Exception {
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("redeem-owner@example.com","long-test-password"));
        registration.register(new AuthRequests.Credentials("redeem-reader@example.com","long-test-password"));
        owner=new AccountPrincipal(users.findByEmail("redeem-owner@example.com").orElseThrow());
        reader=new AccountPrincipal(users.findByEmail("redeem-reader@example.com").orElseThrow());
        var result=mvc.perform(multipart("/api/files").file(new MockMultipartFile("file","document.bin","application/octet-stream",bytes)).with(user(owner)).with(csrf())).andExpect(status().isCreated()).andReturn();
        fileId=mapper.readTree(result.getResponse().getContentAsString()).get("id").asLong();
    }
    ShareDtos.Created create(ShareLink.Policy policy,Long max) {
        return shares.create(owner.getAccountId(),new ShareDtos.Input(fileId,policy,policy==ShareLink.Policy.PASSWORD?"share-test-password":null,null,max,true,false));
    }
    RedemptionInput token(ShareDtos.Created share,String password){return new RedemptionInput(share.token(),null,password);}
    org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder postJson(String path,RedemptionInput input) throws Exception {
        return post("/api/public/shares/"+path).with(csrf()).contentType("application/json").content(mapper.writeValueAsString(input));
    }
    @Test void guestPreviewThenStreamReservesExactlyOneAndPublishesIdentifiers() throws Exception {
        var share=create(ShareLink.Policy.PUBLIC,1L);
        mvc.perform(postJson("redeem",token(share,null))).andExpect(status().isOk()).andExpect(jsonPath("$.filename").value("document.bin")).andExpect(jsonPath("$.objectKey").doesNotExist());
        assertEquals(0,repository.findById(share.share().id()).orElseThrow().downloadCount);
        var pending=mvc.perform(postJson("download",token(share,null))).andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(pending)).andExpect(status().isOk()).andExpect(content().bytes(bytes))
            .andExpect(header().string("Cache-Control","no-store")).andExpect(header().string("Content-Disposition",org.hamcrest.Matchers.startsWith("attachment")));
        mvc.perform(postJson("download",token(share,null))).andExpect(status().isGone());
        assertEquals(1,repository.findById(share.share().id()).orElseThrow().downloadCount);
        var published=events.stream(ShareDownloadEvent.class).toList();assertEquals(1,published.size());
        assertEquals(fileId,published.get(0).fileId());assertEquals(owner.getAccountId(),published.get(0).ownerId());

        // Fetch transfer mode omits Content-Disposition: attachment to avoid download-extension hijacking
        var fetchShare=create(ShareLink.Policy.PUBLIC,1L);
        var pendingFetch=mvc.perform(postJson("download",token(fetchShare,null)).header("X-Dvault-Transfer","fetch"))
            .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(pendingFetch)).andExpect(status().isOk()).andExpect(content().bytes(bytes))
            .andExpect(header().string("Cache-Control","no-store"))
            .andExpect(header().string("Content-Type","application/vnd.dvault.blob"))
            .andExpect(header().doesNotExist("Content-Disposition"));
    }
    @Test void passwordProtectedCodesRequireCorrectPassword() throws Exception {
        var share=create(ShareLink.Policy.PASSWORD,null);
        var wrong=new RedemptionInput(null,share.code().toLowerCase(Locale.ROOT),"wrong");
        mvc.perform(postJson("redeem",wrong)).andExpect(status().isForbidden());
        mvc.perform(postJson("redeem",new RedemptionInput(null,share.code(),"share-test-password"))).andExpect(status().isOk());
        assertEquals(0,repository.findById(share.share().id()).orElseThrow().downloadCount);
    }
    @Test void restrictedAccessUsesActualGrantsAndRevocation() throws Exception {
        var share=create(ShareLink.Policy.RESTRICTED,null);
        mvc.perform(postJson("redeem",token(share,null))).andExpect(status().isForbidden());
        mvc.perform(postJson("redeem",token(share,null)).with(user(reader))).andExpect(status().isForbidden());
        permissions.grant(owner.getAccountId(),fileId,reader.getUsername());
        mvc.perform(postJson("redeem",token(share,null)).with(user(reader))).andExpect(status().isOk());
        permissions.revoke(owner.getAccountId(),fileId,reader.getAccountId());
        mvc.perform(postJson("download",token(share,null)).with(user(reader))).andExpect(status().isForbidden());
        assertEquals(0,events.stream(ShareDownloadEvent.class).count());
    }
    @Test void expiredRevokedAndDeletedSharesCannotDownload() throws Exception {
        var share=create(ShareLink.Policy.PUBLIC,null);
        var stored=repository.findById(share.share().id()).orElseThrow();stored.expiresAt=Instant.now().minusSeconds(1);repository.saveAndFlush(stored);
        mvc.perform(postJson("download",token(share,null))).andExpect(status().isGone());
        stored.expiresAt=null;stored.revokedAt=Instant.now();repository.saveAndFlush(stored);
        mvc.perform(postJson("download",token(share,null))).andExpect(status().isGone());
        repository.deleteById(stored.id);
        mvc.perform(postJson("redeem",token(share,null))).andExpect(status().isNotFound());
        assertEquals(0,events.stream(ShareDownloadEvent.class).count());
    }
    @Test void credentialsAreBodyOnlyCsrfProtectedAndUnknownHashesAreConcealed() throws Exception {
        var share=create(ShareLink.Policy.PUBLIC,null);
        mvc.perform(post("/api/public/shares/redeem").contentType("application/json").content(mapper.writeValueAsString(token(share,null)))).andExpect(status().isForbidden());
        mvc.perform(postJson("redeem",new RedemptionInput(share.token(),share.code(),null))).andExpect(status().isBadRequest());
        mvc.perform(postJson("redeem",new RedemptionInput("a".repeat(64),null,null))).andExpect(status().isNotFound());
        mvc.perform(get("/api/public/shares/download").param("token",share.token())).andExpect(status().isUnauthorized());
    }
    @Test void publicEndpointReportsRateLimitWithoutTrustingForwardedHeaders() throws Exception {
        String address="192.0.2.1";
        for(int i=0;i<1000;i++) limiter.check(address);
        mvc.perform(postJson("redeem",new RedemptionInput("a".repeat(64),null,null))
            .with(request -> { request.setRemoteAddr(address); return request; })
            .header("X-Forwarded-For","192.0.2.2"))
            .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After","60"));
    }
    @Test void concurrentReservationsNeverExceedTheLimit() throws Exception {
        var share=create(ShareLink.Policy.PUBLIC,1L);var start=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(6)) {
            var futures=new ArrayList<Future<Boolean>>();
            for(int i=0;i<6;i++) futures.add(pool.submit(()->{start.await();try{redemption.reserve(token(share,null),null);return true;}catch(ShareException ex){assertEquals(410,ex.status);return false;}}));
            start.countDown();int success=0;for(var future:futures) if(future.get(20,TimeUnit.SECONDS))success++;
            assertEquals(1,success);
        }
        assertEquals(1,repository.findById(share.share().id()).orElseThrow().downloadCount);
    }
    @Test void missingStorageStillConsumesReservedSlotWithoutLeakingObjectKey() throws Exception {
        var share=create(ShareLink.Policy.PUBLIC,1L);
        // Remove only this test file to exercise a failed object read.
        var key=storageDir.resolve(files.findById(fileId).orElseThrow().getObjectKey());
        java.nio.file.Files.delete(key);
        mvc.perform(postJson("download",token(share,null))).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.message").value("File download is unavailable"));
        assertEquals(1,repository.findById(share.share().id()).orElseThrow().downloadCount);
    }
}
