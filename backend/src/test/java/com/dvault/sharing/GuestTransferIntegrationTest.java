package com.dvault.sharing;

import com.dvault.storage.StorageKeys;
import com.dvault.storage.StorageProvider;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "dvault.sharing.code-hmac-key=test-only-hmac-key-at-least-32-bytes",
        "dvault.sharing.attempts-per-minute=1000",
        "dvault.guest.cleanup-interval-ms=3600000"
})
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class GuestTransferIntegrationTest {
    @TempDir static Path storageDir;

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry props) {
        props.add("dvault.storage.local.root-dir", () -> storageDir.toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired GuestTransferRepository repository;
    @Autowired GuestTransferCleanupScheduler scheduler;
    @Autowired StorageProvider storage;

    @BeforeEach
    void clean() {
        for (GuestTransfer transfer : repository.findAll()) {
            if (storage.exists(transfer.getObjectKey())) {
                storage.delete(transfer.getObjectKey());
            }
        }
        repository.deleteAll();
    }

    @Test
    void anonymousUploadThenPreviewAndDownloadViaShareEndpoints() throws Exception {
        byte[] payload = "emergency-report-payload".getBytes(StandardCharsets.UTF_8);
        var file = new MockMultipartFile("file", "urgent.txt", "text/plain", payload);

        var uploadResult = mvc.perform(multipart("/api/public/guest-transfers")
                        .file(file)
                        .with(csrf()))
                .andExpect(status().isCreated())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.filename").value("urgent.txt"))
                .andExpect(jsonPath("$.sizeBytes").value(payload.length))
                .andExpect(jsonPath("$.ttlSeconds").value(600))
                .andReturn();

        var created = mapper.readTree(uploadResult.getResponse().getContentAsString());
        String token = created.get("token").asText();
        assertTrue(token.matches("[a-f0-9]{64}"));

        var rows = repository.findAll();
        assertEquals(1, rows.size());
        assertEquals(ShareLinkFactory.hash(token), rows.get(0).getTokenHash());
        assertTrue(rows.get(0).getObjectKey().startsWith("vault/guest/"));
        assertTrue(storage.exists(rows.get(0).getObjectKey()));

        // Preview via existing public share endpoint
        String redeemBody = mapper.writeValueAsString(new RedemptionInput(token, null, null));
        mvc.perform(post("/api/public/shares/redeem")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(redeemBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filename").value("urgent.txt"))
                .andExpect(jsonPath("$.sizeBytes").value(payload.length))
                .andExpect(jsonPath("$.policy").value("PUBLIC"))
                .andExpect(jsonPath("$.expiresAt").isNotEmpty());

        // Download via existing public share endpoint using fetch transfer mode
        var pending = mvc.perform(post("/api/public/shares/download")
                        .with(csrf())
                        .header("X-Dvault-Transfer", "fetch")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(redeemBody))
                .andExpect(request().asyncStarted())
                .andReturn();
        mvc.perform(asyncDispatch(pending))
                .andExpect(status().isOk())
                .andExpect(content().bytes(payload))
                .andExpect(header().string("Content-Type", "application/vnd.dvault.blob"));

        assertEquals(1L, repository.findAll().get(0).getDownloadCount());
    }

    @Test
    void rejectsFilesLargerThan10MbAndEmptyFiles() throws Exception {
        byte[] oversized = new byte[10 * 1024 * 1024 + 1];
        var tooBig = new MockMultipartFile("file", "big.bin", "application/octet-stream", oversized);

        mvc.perform(multipart("/api/public/guest-transfers")
                        .file(tooBig)
                        .with(csrf()))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.code").value("FILE_TOO_LARGE"));

        var empty = new MockMultipartFile("file", "empty.txt", "text/plain", new byte[0]);
        mvc.perform(multipart("/api/public/guest-transfers")
                        .file(empty)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_FILE"));

        assertEquals(0, repository.count());
    }

    @Test
    void expiredTransferIsRejectedAndPurgedFromStorageAndDatabase() throws Exception {
        String token = "a".repeat(64);
        byte[] payload = "expired-file".getBytes(StandardCharsets.UTF_8);
        String key = StorageKeys.generateGuestObjectKey();
        storage.put(key, new ByteArrayInputStream(payload), payload.length, "text/plain");
        Instant past = Instant.now().minusSeconds(10);
        repository.saveAndFlush(new GuestTransfer(
                ShareLinkFactory.hash(token),
                key,
                "old.txt",
                "text/plain",
                payload.length,
                past,
                past.minusSeconds(600)));

        String body = mapper.writeValueAsString(new RedemptionInput(token, null, null));
        mvc.perform(post("/api/public/shares/redeem")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("SHARE_EXPIRED"));

        assertFalse(storage.exists(key));
        assertEquals(0, repository.count());

        // Subsequent request sees 404 because DB row is completely removed
        mvc.perform(post("/api/public/shares/redeem")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isNotFound());
    }

    @Test
    void scheduledSweeperDeletesExpiredFilesAndKeepsActiveTransfers() {
        byte[] expiredData = "stale".getBytes(StandardCharsets.UTF_8);
        String expiredKey = StorageKeys.generateGuestObjectKey();
        storage.put(expiredKey, new ByteArrayInputStream(expiredData), expiredData.length, "text/plain");
        repository.saveAndFlush(new GuestTransfer(
                ShareLinkFactory.hash("b".repeat(64)),
                expiredKey,
                "stale.txt",
                "text/plain",
                expiredData.length,
                Instant.now().minusSeconds(5),
                Instant.now().minusSeconds(605)));

        byte[] activeData = "fresh".getBytes(StandardCharsets.UTF_8);
        String activeKey = StorageKeys.generateGuestObjectKey();
        storage.put(activeKey, new ByteArrayInputStream(activeData), activeData.length, "text/plain");
        repository.saveAndFlush(new GuestTransfer(
                ShareLinkFactory.hash("c".repeat(64)),
                activeKey,
                "fresh.txt",
                "text/plain",
                activeData.length,
                Instant.now().plusSeconds(500),
                Instant.now()));

        scheduler.cleanupExpiredTransfers();

        assertFalse(storage.exists(expiredKey));
        assertTrue(storage.exists(activeKey));
        assertEquals(1, repository.count());
        assertEquals("fresh.txt", repository.findAll().get(0).getOriginalName());
    }

    @Test
    void manualRevokeDeletesObjectFromStorageAndDatabase() throws Exception {
        byte[] payload = "one-time-doc".getBytes(StandardCharsets.UTF_8);
        var uploadResult = mvc.perform(multipart("/api/public/guest-transfers")
                        .file(new MockMultipartFile("file", "quick.txt", "text/plain", payload))
                        .with(csrf()))
                .andExpect(status().isCreated())
                .andReturn();
        String token = mapper.readTree(uploadResult.getResponse().getContentAsString()).get("token").asText();
        String key = repository.findAll().get(0).getObjectKey();
        assertTrue(storage.exists(key));

        mvc.perform(post("/api/public/guest-transfers/revoke")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("token", token))))
                .andExpect(status().isNoContent());

        assertFalse(storage.exists(key));
        assertEquals(0, repository.count());

        mvc.perform(post("/api/public/shares/redeem")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(new RedemptionInput(token, null, null))))
                .andExpect(status().isNotFound());
    }
}
