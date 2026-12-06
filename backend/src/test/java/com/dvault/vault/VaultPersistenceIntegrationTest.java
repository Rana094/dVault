package com.dvault.vault;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.dvault.auth.AuthRequests;
import com.dvault.auth.RegistrationService;
import com.dvault.security.AccountPrincipal;
import com.dvault.storage.LocalStorageProvider;
import com.dvault.storage.StorageException;
import com.dvault.storage.StorageProvider;
import com.dvault.user.UserAccountRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class VaultPersistenceIntegrationTest {
    @TempDir static Path storageDir;

    @DynamicPropertySource
    static void storageProps(DynamicPropertyRegistry registry) {
        registry.add("dvault.storage.mode", () -> "local");
        registry.add("dvault.storage.local.root-dir", () -> storageDir.toAbsolutePath().toString());
        registry.add("dvault.storage.max-file-size-bytes", () -> "2048");
        registry.add("dvault.storage.user-quota-bytes", () -> "4096");
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> "2");
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired VaultFileRepository files;
    @Autowired UserAccountRepository users;
    @Autowired RegistrationService registration;
    @MockitoSpyBean StorageProvider storage;

    AccountPrincipal owner;

    @BeforeEach
    void setupAccount() {
        reset(storage);
        files.deleteAllInBatch();
        users.deleteAll();
        registration.register(new AuthRequests.Credentials("persist@example.com", "test-only-password"));
        owner = new AccountPrincipal(users.findByEmail("persist@example.com").orElseThrow());
    }

    @AfterEach
    void cleanup() {
        reset(storage);
        files.deleteAllInBatch();
        users.deleteAll();
    }

    @Test
    void persistsUploadedBytesAcrossRestartedStorageAdapter() throws Exception {
        byte[] payload = "durable-volume-payload".getBytes(StandardCharsets.UTF_8);
        var part = new MockMultipartFile("file", "durable.txt", "not-a-valid-mime", payload);

        var created = mvc.perform(multipart("/api/files").file(part).with(user(owner)).with(csrf()))
                .andExpect(status().isCreated())
                .andReturn();
        long fileId = mapper.readTree(created.getResponse().getContentAsString()).get("id").asLong();

        VaultFile saved = files.findById(fileId).orElseThrow();
        var restartedAdapter = new LocalStorageProvider(storageDir, 2048L);
        assertTrue(restartedAdapter.exists(saved.getObjectKey()));
        try (InputStream stream = restartedAdapter.get(saved.getObjectKey())) {
            assertArrayEquals(payload, stream.readAllBytes());
        }

        var pendingDownload = mvc.perform(get("/api/files/" + fileId + "/download").with(user(owner)))
                .andExpect(request().asyncStarted())
                .andReturn();
        mvc.perform(asyncDispatch(pendingDownload))
                .andExpect(status().isOk())
                .andExpect(content().contentType("application/octet-stream"))
                .andExpect(content().bytes(payload));
    }

    @Test
    void rollsBackMetadataOnStorageFailureForUploadAndDelete() throws Exception {
        doThrow(StorageException.ioFailure("simulated disk full", null))
                .when(storage).put(anyString(), any(), anyLong(), anyString());

        var failedPart = new MockMultipartFile("file", "fail.txt", "text/plain", "abc".getBytes(StandardCharsets.UTF_8));
        mvc.perform(multipart("/api/files").file(failedPart).with(user(owner)).with(csrf()))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("STORAGE_IO_ERROR"));
        assertEquals(0L, files.count());

        reset(storage);
        var okPart = new MockMultipartFile("file", "keep.txt", "text/plain", "keep-me".getBytes(StandardCharsets.UTF_8));
        var created = mvc.perform(multipart("/api/files").file(okPart).with(user(owner)).with(csrf()))
                .andExpect(status().isCreated())
                .andReturn();
        long fileId = mapper.readTree(created.getResponse().getContentAsString()).get("id").asLong();

        doThrow(StorageException.ioFailure("simulated delete error", null))
                .when(storage).delete(anyString());
        mvc.perform(delete("/api/files/" + fileId).with(user(owner)).with(csrf()))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("STORAGE_IO_ERROR"));
        assertTrue(files.findById(fileId).isPresent());
    }
}
